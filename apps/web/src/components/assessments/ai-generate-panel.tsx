'use client';

import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import type { QuizQuestion, QuestionType, CodingProblem, ProgrammingLanguage } from '@eduverse/types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Sparkles, ChevronDown, ChevronUp, Loader2, AlertCircle } from 'lucide-react';
import { toast } from 'sonner';
import {
  generateQuizQuestionsAction, generateCodingProblemsAction, isAiConfiguredAction, type Difficulty,
} from '@/lib/ai-generator';
import { textareaCls } from './shared';
import { useServerAuth } from '@/lib/use-server-auth';

const QUESTION_TYPES: { value: QuestionType; label: string }[] = [
  { value: 'mcq', label: 'Multiple Choice' },
  { value: 'true_false', label: 'True / False' },
  { value: 'short_answer', label: 'Short Answer' },
];

type Props =
  | {
      mode: 'quiz';
      courseName?: string;
      onGenerated: (r: { suggestedTitle: string; questions: QuizQuestion[] }) => void;
    }
  | {
      mode: 'coding';
      courseName?: string;
      languages: ProgrammingLanguage[];
      onGenerated: (r: { suggestedTitle: string; problems: CodingProblem[] }) => void;
    };

export function AiGeneratePanel(props: Props) {
  const isQuiz = props.mode === 'quiz';
  const [open, setOpen] = useState(false);
  const [topic, setTopic] = useState('');
  const [count, setCount] = useState(isQuiz ? 10 : 2);
  const [difficulty, setDifficulty] = useState<Difficulty>('mixed');
  const [types, setTypes] = useState<QuestionType[]>(['mcq', 'true_false']);
  const [points, setPoints] = useState(isQuiz ? 1 : 20);
  const [notes, setNotes] = useState('');

  const { auth, ready } = useServerAuth();
  const { data: configured } = useQuery({
    queryKey: ['aiConfigured'],
    queryFn: () => isAiConfiguredAction(auth),
    enabled: ready,
    staleTime: Infinity,
  });

  const mutation = useMutation({
    mutationFn: async () => {
      if (props.mode === 'quiz') {
        const res = await generateQuizQuestionsAction(auth, { topic, courseName: props.courseName, count, difficulty, types, pointsPerQuestion: points, notes });
        if (res.success) props.onGenerated(res.data);
        return res.success ? { ok: true as const, n: res.data.questions.length } : { ok: false as const, error: res.error };
      }
      const res = await generateCodingProblemsAction(auth, { topic, courseName: props.courseName, count, difficulty, languages: props.languages, pointsPerProblem: points, notes });
      if (res.success) props.onGenerated(res.data);
      return res.success ? { ok: true as const, n: res.data.problems.length } : { ok: false as const, error: res.error };
    },
    onSuccess: (r) => {
      if (!r.ok) { toast.error(r.error); return; }
      toast.success(`Added ${r.n} AI-generated ${isQuiz ? 'question' : 'problem'}${r.n === 1 ? '' : 's'}`, {
        description: isQuiz ? 'Review each question and answer before publishing.' : 'Review the statements and expected outputs before publishing.',
      });
      setOpen(false);
    },
    onError: () => toast.error('AI generation failed. Please try again.'),
  });

  const canGenerate = !!topic.trim() && (!isQuiz || types.length > 0) && !mutation.isPending;

  return (
    <div className="rounded-xl border border-primary/30 bg-primary/[0.03]">
      <button type="button" onClick={() => setOpen(o => !o)} className="w-full flex items-center gap-2 px-3 py-2.5 text-left">
        <Sparkles className="w-4 h-4 text-primary" />
        <span className="text-xs font-semibold text-foreground">Generate with AI</span>
        <span className="text-[10px] text-muted-foreground hidden sm:inline">
          — enter a topic and get {isQuiz ? 'quiz questions' : 'coding problems with test cases'}
        </span>
        <span className="ml-auto">{open ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}</span>
      </button>

      {open && (
        <div className="px-3 pb-3 space-y-3 border-t border-primary/20 pt-3">
          {configured === false && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/5 px-2.5 py-2 text-[11px] text-amber-700 dark:text-amber-400">
              <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>AI is not configured. Add <code className="font-mono">GROQ_API_KEY</code> to <code className="font-mono">.env.local (project root)</code> and restart the server.</span>
            </div>
          )}

          <div className="space-y-1.5">
            <Label className="text-[11px] font-semibold">Topic</Label>
            <Input
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && canGenerate) { e.preventDefault(); mutation.mutate(); } }}
              placeholder={isQuiz ? 'e.g. Binary search trees — insertion, deletion and traversals' : 'e.g. Sliding window on arrays'}
              className="h-9 text-xs rounded-xl"
              disabled={mutation.isPending}
            />
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div className="space-y-1.5">
              <Label className="text-[11px] font-semibold">{isQuiz ? 'Questions' : 'Problems'}</Label>
              <Input type="number" min={1} max={isQuiz ? 30 : 5} value={count} onChange={(e) => setCount(Number(e.target.value))} className="h-8 text-xs rounded-lg" disabled={mutation.isPending} />
            </div>
            <div className="space-y-1.5">
              <Label className="text-[11px] font-semibold">Difficulty</Label>
              <Select value={difficulty} onValueChange={(v) => setDifficulty(v as Difficulty)} disabled={mutation.isPending}>
                <SelectTrigger className="h-8 text-xs rounded-lg"><SelectValue /></SelectTrigger>
                <SelectContent className="rounded-xl text-xs">
                  <SelectItem value="mixed">Mixed</SelectItem>
                  <SelectItem value="easy">Easy</SelectItem>
                  <SelectItem value="medium">Medium</SelectItem>
                  <SelectItem value="hard">Hard</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-[11px] font-semibold">{isQuiz ? 'Points each' : 'Points / problem'}</Label>
              <Input type="number" min={1} value={points} onChange={(e) => setPoints(Number(e.target.value))} className="h-8 text-xs rounded-lg" disabled={mutation.isPending} />
            </div>
          </div>

          {isQuiz && (
            <div className="space-y-1.5">
              <Label className="text-[11px] font-semibold">Question types</Label>
              <div className="flex flex-wrap gap-1.5">
                {QUESTION_TYPES.map(t => {
                  const on = types.includes(t.value);
                  return (
                    <button
                      key={t.value}
                      type="button"
                      disabled={mutation.isPending}
                      onClick={() => setTypes(p => (on ? p.filter(x => x !== t.value) : [...p, t.value]))}
                      className={`text-[11px] px-2.5 py-1 rounded-lg border transition-colors ${
                        on ? 'bg-primary/10 border-primary/40 text-primary' : 'bg-background border-border/70 text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {t.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <Label className="text-[11px] font-semibold">Extra instructions <span className="font-normal text-muted-foreground">(optional)</span></Label>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={2}
              placeholder={isQuiz ? 'e.g. Focus on time complexity; include one question on AVL rotations' : 'e.g. Avoid recursion; input size up to 10^5'}
              className={textareaCls}
              disabled={mutation.isPending}
            />
          </div>

          <div className="flex items-center gap-3">
            <Button type="button" size="sm" className="h-8 text-xs gap-1.5" onClick={() => mutation.mutate()} disabled={!canGenerate || configured === false}>
              {mutation.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
              {mutation.isPending ? 'Generating…' : 'Generate'}
            </Button>
            <p className="text-[10px] text-muted-foreground">
              {mutation.isPending
                ? 'This can take up to a minute.'
                : `Results are added to this ${isQuiz ? 'quiz' : 'exam'} for you to review and edit — nothing is published automatically.`}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
