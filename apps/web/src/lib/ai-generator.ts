'use server';

/**
 * AI generation of quiz questions and coding problems from a topic, using structured
 * outputs (the response must match the Zod schema).
 *
 * Provider (set in .env.local (project root)) — the first one configured is used:
 *  - GROQ_API_KEY        → Groq        (model: GROQ_MODEL, default openai/gpt-oss-120b)
 *  - OPENROUTER_API_KEY  → OpenRouter  (model: OPENROUTER_MODEL, default anthropic/claude-opus-5.5)
 *  - ANTHROPIC_API_KEY   → Anthropic API directly
 */

import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod/v4';
import type { QuizQuestion, QuestionType, CodingProblem, ProgrammingLanguage } from '@eduverse/types';
import type { Auth } from './assessments-actions';
import { requireStaff } from './caller-guard';

const MODEL = 'claude-opus-5-5';

type Result<T> = { success: true; data: T } | { success: false; error: string };
export type Difficulty = 'easy' | 'medium' | 'hard' | 'mixed';

const uid = (p: string) => `${p}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
const normalizeDifficulty = (d: string): CodingProblem['difficulty'] => {
  const v = d.trim().toLowerCase();
  return v === 'hard' ? 'hard' : v === 'medium' ? 'medium' : 'easy';
};
const normalizeType = (t: string): QuestionType | null => {
  const v = t.trim().toLowerCase().replace(/[\s/-]+/g, '_');
  if (v === 'mcq' || v.includes('multiple')) return 'mcq';
  if (v.startsWith('true') || v === 'tf' || v === 'boolean') return 'true_false';
  if (v.startsWith('short')) return 'short_answer';
  return null;
};
const clampInt = (n: number, min: number, max: number) => Math.max(min, Math.min(max, Math.round(Number(n) || min)));

function getClient(): Anthropic | null {
  if (!process.env.ANTHROPIC_API_KEY) return null;
  return new Anthropic();
}

const envKey = (name: string) => (process.env[name] || '').trim().replace(/^["']|["']$/g, '');

/** OpenAI-compatible providers that support json_schema structured output. */
interface CompatProvider {
  name: string;
  keyVar: string;
  modelVar: string;
  defaultModel: string;
  url: string;
  extraHeaders?: Record<string, string>;
  extraBody?: Record<string, unknown>;
  creditsHint?: string;
}

const PROVIDERS: CompatProvider[] = [
  {
    name: 'Groq',
    keyVar: 'GROQ_API_KEY',
    modelVar: 'GROQ_MODEL',
    defaultModel: 'openai/gpt-oss-120b',
    url: 'https://api.groq.com/openai/v1/chat/completions',
    extraBody: { reasoning_effort: 'medium' },
    creditsHint: 'Groq free-tier limit reached. Wait a minute, generate fewer items, or upgrade at console.groq.com.',
  },
  {
    name: 'OpenRouter',
    keyVar: 'OPENROUTER_API_KEY',
    modelVar: 'OPENROUTER_MODEL',
    defaultModel: 'anthropic/claude-opus-5.5',
    url: 'https://openrouter.ai/api/v1/chat/completions',
    extraHeaders: { 'X-Title': 'EduVerse', ...(process.env.NEXT_PUBLIC_APP_URL ? { 'HTTP-Referer': process.env.NEXT_PUBLIC_APP_URL } : {}) },
    // Only route to providers that honour the JSON schema
    extraBody: { provider: { require_parameters: true } },
    creditsHint: 'Your OpenRouter account is out of credits. Add credits at openrouter.ai/credits.',
  },
];

const activeProvider = () => PROVIDERS.find(p => envKey(p.keyVar));

const NOT_CONFIGURED = 'AI generation is not configured. Add GROQ_API_KEY (or OPENROUTER_API_KEY) to .env.local (project root) and restart the server.';

const CONCISE_HINT =
  'Output rules: respond with a single JSON object only. Keep every string concise (no padding, no repeated characters, ' +
  'no trailing whitespace). Use \\n inside strings for line breaks.';

type CallOutcome =
  | { kind: 'ok'; content: string; finish?: string; refusal?: string }
  | { kind: 'json_failed' }
  | { kind: 'error'; error: string };

/**
 * Generates JSON matching the schema via an OpenAI-compatible chat completions API.
 * Strategy: strict json_schema → (on "Failed to generate JSON") retry once with a conciseness hint
 * → fall back to json_object mode with the schema in the prompt. Output is always validated with Zod.
 */
async function generateViaCompatProvider<T>(p: CompatProvider, schema: z.ZodType<T>, system: string, prompt: string): Promise<Result<T>> {
  const model = (process.env[p.modelVar] || p.defaultModel).trim();
  const { $schema: _ignored, ...jsonSchema } = z.toJSONSchema(schema) as Record<string, unknown>;

  const call = async (mode: 'strict' | 'json_object', extraSystem = ''): Promise<CallOutcome> => {
    const sys = [system, extraSystem].filter(Boolean).join('\n\n');
    const response_format = mode === 'strict'
      ? { type: 'json_schema', json_schema: { name: 'generated_content', strict: true, schema: jsonSchema } }
      : { type: 'json_object' };
    let res: Response;
    try {
      res = await fetch(p.url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${envKey(p.keyVar)}`, 'Content-Type': 'application/json', ...p.extraHeaders },
        body: JSON.stringify({
          model,
          max_completion_tokens: 16000,
          messages: [{ role: 'system', content: sys }, { role: 'user', content: prompt }],
          response_format,
          ...p.extraBody,
        }),
        signal: AbortSignal.timeout(180_000),
      });
    } catch (err: any) {
      if (err?.name === 'TimeoutError') return { kind: 'error', error: 'The AI took too long to respond. Try generating fewer items.' };
      return { kind: 'error', error: `Could not reach ${p.name}. Check your internet connection.` };
    }

    const body: any = await res.json().catch(() => null);
    if (res.ok) {
      const choice = body?.choices?.[0];
      return {
        kind: 'ok',
        content: typeof choice?.message?.content === 'string' ? choice.message.content : '',
        finish: choice?.finish_reason,
        refusal: choice?.message?.refusal,
      };
    }

    const msg: string = body?.error?.message || `HTTP ${res.status}`;
    const code: string = body?.error?.code || '';
    if (code === 'json_validate_failed' || /failed to generate json|failed_generation/i.test(msg)) return { kind: 'json_failed' };
    if (res.status === 401) return { kind: 'error', error: `Invalid ${p.keyVar}. Check .env.local (project root).` };
    if (res.status === 402) return { kind: 'error', error: p.creditsHint || `${p.name}: out of credits.` };
    if (res.status === 429 || res.status === 413) {
      const wait = msg.match(/try again in ([\d.]+m?[\d.]*s)/i)?.[1];
      return { kind: 'error', error: wait ? `${p.name} rate limit reached. Try again in ${wait}, or generate fewer items at a time.` : (p.creditsHint || 'AI rate limit reached. Wait a moment and try again.') };
    }
    if (res.status === 404 || /model.*(not found|does not exist|decommissioned)/i.test(msg)) {
      return { kind: 'error', error: `${p.name} model "${model}" is unavailable: ${msg}. Set ${p.modelVar} to another model.` };
    }
    if (/json_schema|response_format|structured/i.test(msg)) {
      return { kind: 'error', error: `${p.name} model "${model}" doesn't support structured output. Set ${p.modelVar} to a model that does.` };
    }
    return { kind: 'error', error: `${p.name} error: ${msg}` };
  };

  const parse = (o: Extract<CallOutcome, { kind: 'ok' }>): Result<T> | null => {
    if (!o.content) return null;
    try {
      // Some models wrap JSON in ``` fences
      const parsed = schema.safeParse(JSON.parse(o.content.replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, '')));
      if (parsed.success) return { success: true, data: parsed.data };
      console.error(`${p.name} output failed validation:`, parsed.error.issues.slice(0, 5));
    } catch { /* invalid JSON */ }
    return null;
  };

  const attempts: [mode: 'strict' | 'json_object', hint: string][] = [
    ['strict', ''],
    ['strict', CONCISE_HINT],
    ['json_object', `${CONCISE_HINT}\nThe JSON object MUST match this JSON Schema exactly (all fields required, no extra fields):\n${JSON.stringify(jsonSchema)}`],
  ];

  let last: CallOutcome | null = null;
  for (const [mode, hint] of attempts) {
    const outcome = await call(mode, hint);
    last = outcome;
    if (outcome.kind === 'error') return { success: false, error: outcome.error };
    if (outcome.kind === 'json_failed') continue; // try the next strategy
    if (outcome.refusal) return { success: false, error: 'The AI declined this topic. Try rephrasing it.' };
    const result = parse(outcome);
    if (result) return result;
    // Truncated or schema-invalid output: try the next strategy
  }

  if (last?.kind === 'ok' && last.finish === 'length') {
    return { success: false, error: 'The response was too long. Try generating fewer items at a time.' };
  }
  return { success: false, error: `${p.name} couldn't produce valid output after 3 tries. Try fewer items or a more specific topic.` };
}

/** Generates schema-valid output with the first configured provider (Groq → OpenRouter → Anthropic). */
async function generateStructured<T>(
  schema: z.ZodType<T>,
  system: string,
  prompt: string,
): Promise<Result<T>> {
  const compat = activeProvider();
  if (compat) return generateViaCompatProvider(compat, schema, system, prompt);

  const client = getClient();
  if (!client) return { success: false, error: NOT_CONFIGURED };

  try {
    const response = await client.beta.messages.parse({
      model: MODEL,
      max_tokens: 16000,
      // If a safety classifier declines, the API retries on a fallback model automatically
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: {
        effort: 'medium',
        format: betaZodOutputFormat(schema),
      },
      system,
      messages: [{ role: 'user', content: prompt }],
    });

    if (response.stop_reason === 'refusal') {
      return { success: false, error: 'The AI declined this topic. Try rephrasing it.' };
    }
    if (response.stop_reason === 'max_tokens') {
      return { success: false, error: 'The response was too long. Try generating fewer items at a time.' };
    }
    if (!response.parsed_output) {
      return { success: false, error: 'The AI returned an unexpected response. Please try again.' };
    }
    return { success: true, data: response.parsed_output as T };
  } catch (error) {
    if (error instanceof Anthropic.AuthenticationError) {
      return { success: false, error: 'Invalid ANTHROPIC_API_KEY. Check .env.local (project root).' };
    }
    if (error instanceof Anthropic.RateLimitError) {
      return { success: false, error: 'AI rate limit reached. Wait a moment and try again.' };
    }
    if (error instanceof Anthropic.BadRequestError) {
      return { success: false, error: `AI request rejected: ${error.message}` };
    }
    if (error instanceof Anthropic.APIConnectionError) {
      return { success: false, error: 'Could not reach the AI service. Check your internet connection.' };
    }
    if (error instanceof Anthropic.APIError) {
      return { success: false, error: `AI service error (${error.status}). Please try again.` };
    }
    console.error('AI generation failed:', error);
    return { success: false, error: 'AI generation failed. Please try again.' };
  }
}

/** Signed-in staff only; anyone else is told AI is not available. */
export async function isAiConfiguredAction(auth: Auth): Promise<boolean> {
  if (!(await requireStaff(auth)).ok) return false;
  return !!activeProvider() || !!process.env.ANTHROPIC_API_KEY;
}

// ============================================================
// Quiz questions
// ============================================================

const QuizSchema = z.object({
  suggestedTitle: z.string().describe('A short quiz title for this topic'),
  questions: z.array(
    z.object({
      type: z.string().describe('One of: mcq, true_false, short_answer'),
      text: z.string().describe('The question text'),
      options: z
        .array(z.string())
        .describe('For mcq: exactly 4 distinct options. For true_false: ["True","False"]. For short_answer: empty array.'),
      correctAnswer: z
        .string()
        .describe('For mcq/true_false: copied exactly from options. For short_answer: a single short canonical answer (1-3 words).'),
      explanation: z.string().describe('One or two sentences explaining why the answer is correct'),
      difficulty: z.string().describe('One of: easy, medium, hard'),
    }),
  ),
});

export interface GenerateQuizInput {
  topic: string;
  courseName?: string;
  count: number;
  difficulty: Difficulty;
  types: QuestionType[];
  pointsPerQuestion?: number;
  notes?: string;
}

/** Signed-in staff only. */
export async function generateQuizQuestionsAction(
  auth: Auth,
  input: GenerateQuizInput,
): Promise<Result<{ suggestedTitle: string; questions: QuizQuestion[] }>> {
  const g = await requireStaff(auth);
  if (!g.ok) return { success: false, error: g.error };
  const topic = String(input?.topic || '').trim();
  if (!topic) return { success: false, error: 'Enter a topic' };
  const count = clampInt(input.count, 1, 30);
  const types = input.types.length ? input.types : (['mcq'] as QuestionType[]);
  const points = clampInt(input.pointsPerQuestion ?? 1, 1, 100);

  const system =
    'You write accurate, unambiguous assessment questions for university engineering courses. ' +
    'Every question must have exactly one defensible correct answer. Avoid trick questions, "all of the above", ' +
    'and options that differ only trivially. Short-answer questions must have a single short canonical answer ' +
    'that a student would type verbatim (they are graded by case-insensitive exact match), so prefer terms, ' +
    'names, or numbers over phrases.';

  const prompt = [
    `Create ${count} quiz questions on the topic: "${topic}".`,
    input.courseName ? `Course: ${input.courseName}.` : '',
    `Allowed question types: ${types.join(', ')}. Spread the questions across these types.`,
    input.difficulty === 'mixed'
      ? 'Difficulty: a mix of easy, medium and hard.'
      : `Difficulty: ${input.difficulty}.`,
    input.notes?.trim() ? `Additional instructions from the faculty member: ${input.notes.trim()}` : '',
  ].filter(Boolean).join('\n');

  const res = await generateStructured(QuizSchema, system, prompt);
  if (!res.success) return res;

  // Post-validate: drop anything the grader couldn't handle correctly
  const questions: QuizQuestion[] = [];
  for (const raw of res.data.questions) {
    const q = { ...raw, type: normalizeType(raw.type) };
    if (!q.type || !types.includes(q.type) || !q.text.trim()) continue;
    if (q.type === 'mcq') {
      const opts = [...new Set(q.options.map(o => o.trim()).filter(Boolean))];
      const correct = opts.find(o => o.toLowerCase() === q.correctAnswer.trim().toLowerCase());
      if (opts.length < 2 || !correct) continue;
      questions.push({ id: uid('q'), type: 'mcq', text: q.text.trim(), options: opts, correctAnswer: correct, points, explanation: q.explanation });
    } else if (q.type === 'true_false') {
      const ans = q.correctAnswer.trim().toLowerCase();
      if (ans !== 'true' && ans !== 'false') continue;
      questions.push({ id: uid('q'), type: 'true_false', text: q.text.trim(), options: ['True', 'False'], correctAnswer: ans === 'true' ? 'True' : 'False', points, explanation: q.explanation });
    } else {
      if (!q.correctAnswer.trim()) continue;
      questions.push({ id: uid('q'), type: 'short_answer', text: q.text.trim(), correctAnswer: q.correctAnswer.trim(), points, explanation: q.explanation });
    }
  }

  if (!questions.length) return { success: false, error: 'The AI did not return usable questions. Try again or adjust the topic.' };
  return { success: true, data: { suggestedTitle: res.data.suggestedTitle, questions: questions.slice(0, count) } };
}

// ============================================================
// Coding problems
// ============================================================

const TestCaseSchema = z.object({
  input: z.string().describe('Exact stdin contents, using \\n between lines'),
  expectedOutput: z.string().describe('Exact expected stdout for that input, trimmed'),
});

const CodingSchema = z.object({
  suggestedTitle: z.string().describe('A short exam title for this topic'),
  problems: z.array(
    z.object({
      title: z.string(),
      difficulty: z.string().describe('One of: easy, medium, hard'),
      statement: z.string().describe('Markdown problem statement with one worked example'),
      inputFormat: z.string(),
      outputFormat: z.string(),
      constraints: z.string().describe('One constraint per line'),
      timeLimitSeconds: z.number(),
      memoryLimitMb: z.number(),
      sampleTestCases: z.array(TestCaseSchema).describe('2 sample cases shown to students'),
      hiddenTestCases: z.array(TestCaseSchema).describe('4 to 6 hidden cases covering edge cases'),
    }),
  ),
});

export interface GenerateCodingInput {
  topic: string;
  courseName?: string;
  count: number;
  difficulty: Difficulty;
  languages: ProgrammingLanguage[];
  pointsPerProblem?: number;
  notes?: string;
}

/** Signed-in staff only. */
export async function generateCodingProblemsAction(
  auth: Auth,
  input: GenerateCodingInput,
): Promise<Result<{ suggestedTitle: string; problems: CodingProblem[] }>> {
  const g = await requireStaff(auth);
  if (!g.ok) return { success: false, error: g.error };
  const topic = String(input?.topic || '').trim();
  if (!topic) return { success: false, error: 'Enter a topic' };
  const count = clampInt(input.count, 1, 5);
  const totalPoints = clampInt(input.pointsPerProblem ?? 20, 1, 1000);

  const system =
    'You write programming lab problems for university students, graded automatically by comparing stdout ' +
    'to the expected output. Problems read from stdin and write to stdout, with a precisely specified ' +
    'input and output format and a single correct output per input (no "print any valid answer"). ' +
    'Before writing each expected output, work the test case through carefully - an incorrect expected ' +
    'output makes the problem unfair. Include edge cases (minimum sizes, duplicates, negatives, boundaries) ' +
    'in the hidden tests. Keep inputs small enough to verify by hand.';

  const prompt = [
    `Create ${count} coding problem${count === 1 ? '' : 's'} on the topic: "${topic}".`,
    input.courseName ? `Course: ${input.courseName}.` : '',
    input.difficulty === 'mixed' ? 'Difficulty: a mix of easy, medium and hard.' : `Difficulty: ${input.difficulty}.`,
    input.languages.length ? `Students may solve them in: ${input.languages.join(', ')}. Keep the I/O language-neutral.` : '',
    input.notes?.trim() ? `Additional instructions from the faculty member: ${input.notes.trim()}` : '',
  ].filter(Boolean).join('\n');

  const res = await generateStructured(CodingSchema, system, prompt);
  if (!res.success) return res;

  const problems: CodingProblem[] = res.data.problems
    .filter(p => p.title.trim() && p.statement.trim() && p.sampleTestCases.length && p.hiddenTestCases.length)
    .slice(0, count)
    .map(p => {
      const samples = p.sampleTestCases.filter(t => t.expectedOutput.trim());
      const hidden = p.hiddenTestCases.filter(t => t.expectedOutput.trim());
      // Spread the problem's points across hidden tests; samples are worth 0 (they're visible)
      const base = Math.floor(totalPoints / Math.max(hidden.length, 1));
      let remainder = totalPoints - base * hidden.length;
      return {
        id: uid('prob'),
        examId: '',
        title: p.title.trim(),
        statement: p.statement.trim(),
        inputFormat: p.inputFormat.trim(),
        outputFormat: p.outputFormat.trim(),
        constraints: p.constraints.trim(),
        difficulty: normalizeDifficulty(p.difficulty),
        timeLimit: Math.min(Math.max(Number(p.timeLimitSeconds) || 2, 0.5), 10),
        memoryLimit: clampInt(p.memoryLimitMb || 256, 32, 1024),
        sampleTestCases: samples.map(t => ({ id: uid('tc'), input: t.input, expectedOutput: t.expectedOutput.trim(), isHidden: false, points: 0 })),
        hiddenTestCases: hidden.map(t => {
          const pts = base + (remainder-- > 0 ? 1 : 0);
          return { id: uid('tc'), input: t.input, expectedOutput: t.expectedOutput.trim(), isHidden: true, points: pts };
        }),
        maxPoints: totalPoints,
      };
    })
    .filter(p => p.sampleTestCases.length && p.hiddenTestCases.length);

  if (!problems.length) return { success: false, error: 'The AI did not return usable problems. Try again or adjust the topic.' };
  return { success: true, data: { suggestedTitle: res.data.suggestedTitle, problems } };
}
