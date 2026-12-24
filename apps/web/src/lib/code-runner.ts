/**
 * Executes student programs for Run / Submit. Server-only (do not import from client code).
 *
 * Engine is chosen by env (.env.local (project root)):
 *   JUDGE0_URL (+ JUDGE0_API_KEY)  → Judge0 (e.g. https://judge0-ce.p.rapidapi.com) — sandboxed
 *   PISTON_URL (+ PISTON_API_KEY)  → self-hosted Piston (e.g. http://localhost:2000) — sandboxed
 *   CODE_RUNNER=local              → runs on THIS machine with no sandbox (development only)
 * CODE_RUNNER=judge0|piston|local forces a specific engine.
 */
import { spawn, spawnSync } from 'child_process';
import { mkdtemp, writeFile, rm } from 'fs/promises';
import { tmpdir } from 'os';
import path from 'path';
import type { ProgrammingLanguage, TestCase, TestCaseResult, Verdict } from '@eduverse/types';

export interface RunInput {
  language: ProgrammingLanguage;
  code: string;
  stdin: string;
  timeLimitSec: number;
  memoryMb: number;
}

export interface RunResult {
  status: 'ok' | 'compile_error' | 'runtime_error' | 'timeout' | 'internal_error';
  stdout: string;
  stderr: string;
  exitCode: number | null;
  timeMs: number;
  /** Human-readable reason for compile/internal errors. */
  message?: string;
}

type Engine = 'judge0' | 'piston' | 'local';

const env = (k: string) => (process.env[k] || '').trim().replace(/^["']|["']$/g, '');
const MAX_OUTPUT = 64 * 1024;
const clip = (s: string) => (s.length > MAX_OUTPUT ? s.slice(0, MAX_OUTPUT) + '\n…[output truncated]' : s);

export function activeEngine(): Engine | null {
  const forced = env('CODE_RUNNER').toLowerCase();
  if (forced === 'judge0' || forced === 'piston' || forced === 'local') return forced;
  if (env('JUDGE0_URL')) return 'judge0';
  if (env('PISTON_URL')) return 'piston';
  return null;
}

export const RUNNER_NOT_CONFIGURED =
  'Code execution is not set up on this server yet. Ask your administrator to configure a code runner (JUDGE0_URL, PISTON_URL or CODE_RUNNER=local).';

export async function runProgram(input: RunInput): Promise<RunResult> {
  const engine = activeEngine();
  if (!engine) return { status: 'internal_error', stdout: '', stderr: '', exitCode: null, timeMs: 0, message: RUNNER_NOT_CONFIGURED };
  try {
    if (engine === 'judge0') return await runJudge0(input);
    if (engine === 'piston') return await runPiston(input);
    return await runLocal(input);
  } catch (err: any) {
    console.error(`[code-runner:${engine}]`, err);
    return { status: 'internal_error', stdout: '', stderr: '', exitCode: null, timeMs: 0, message: `Code runner error: ${err?.message || err}` };
  }
}

// ------------------------------------------------------------
// Judge0
// ------------------------------------------------------------
const JUDGE0_LANG: Record<ProgrammingLanguage, number> = { python: 71, java: 62, cpp: 54, c: 50, javascript: 63 };
const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64');
const unb64 = (s?: string | null) => (s ? Buffer.from(s, 'base64').toString('utf8') : '');

async function runJudge0(i: RunInput): Promise<RunResult> {
  const base = env('JUDGE0_URL').replace(/\/$/, '');
  const key = env('JUDGE0_API_KEY');
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (key) {
    if (/rapidapi\.com/.test(base)) { headers['X-RapidAPI-Key'] = key; headers['X-RapidAPI-Host'] = new URL(base).host; }
    else headers['X-Auth-Token'] = key;
  }
  const res = await fetch(`${base}/submissions?base64_encoded=true&wait=true`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      source_code: b64(i.code), language_id: JUDGE0_LANG[i.language], stdin: b64(i.stdin),
      cpu_time_limit: i.timeLimitSec, wall_time_limit: i.timeLimitSec * 3, memory_limit: i.memoryMb * 1024,
    }),
    signal: AbortSignal.timeout(60_000),
  });
  const j: any = await res.json().catch(() => null);
  if (!res.ok) throw new Error(j?.message || j?.error || `Judge0 HTTP ${res.status}`);
  const statusId: number = j?.status?.id ?? 13;
  const out = { stdout: clip(unb64(j.stdout)), stderr: clip(unb64(j.stderr)), exitCode: j.exit_code ?? null, timeMs: Math.round(Number(j.time || 0) * 1000) };
  if (statusId === 6) return { ...out, status: 'compile_error', message: clip(unb64(j.compile_output)) || 'Compilation failed' };
  if (statusId === 5) return { ...out, status: 'timeout' };
  if (statusId >= 7 && statusId <= 12) return { ...out, status: 'runtime_error', message: j?.status?.description };
  if (statusId === 13 || statusId === 14) return { ...out, status: 'internal_error', message: j?.status?.description };
  return { ...out, status: 'ok' }; // 3 Accepted / 4 Wrong Answer (we compare output ourselves)
}

// ------------------------------------------------------------
// Piston
// ------------------------------------------------------------
const PISTON_LANG: Record<ProgrammingLanguage, { language: string; file: string }> = {
  python: { language: 'python', file: 'main.py' },
  java: { language: 'java', file: 'Main.java' },
  cpp: { language: 'c++', file: 'main.cpp' },
  c: { language: 'c', file: 'main.c' },
  javascript: { language: 'javascript', file: 'main.js' },
};

async function runPiston(i: RunInput): Promise<RunResult> {
  const base = env('PISTON_URL').replace(/\/$/, '');
  const key = env('PISTON_API_KEY');
  const lang = PISTON_LANG[i.language];
  const started = Date.now();
  const res = await fetch(`${base}/api/v2/execute`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: key } : {}) },
    body: JSON.stringify({
      language: lang.language, version: '*', files: [{ name: lang.file, content: i.code }], stdin: i.stdin,
      run_timeout: Math.round(i.timeLimitSec * 1000), compile_timeout: 15_000, run_memory_limit: i.memoryMb * 1024 * 1024,
    }),
    signal: AbortSignal.timeout(60_000),
  });
  const j: any = await res.json().catch(() => null);
  if (!res.ok) throw new Error(j?.message || `Piston HTTP ${res.status}`);
  if (j.compile && j.compile.code !== 0) {
    return { status: 'compile_error', stdout: '', stderr: clip(j.compile.stderr || ''), exitCode: j.compile.code, timeMs: 0, message: clip(j.compile.stderr || j.compile.output || 'Compilation failed') };
  }
  const run = j.run || {};
  const out = { stdout: clip(run.stdout || ''), stderr: clip(run.stderr || ''), exitCode: run.code ?? null, timeMs: Date.now() - started };
  if (run.signal === 'SIGKILL' && run.code === null) return { ...out, status: 'timeout' };
  if (run.code !== 0) return { ...out, status: 'runtime_error' };
  return { ...out, status: 'ok' };
}

// ------------------------------------------------------------
// Local (development only — NOT sandboxed)
// ------------------------------------------------------------
function exists(cmd: string) {
  const r = spawnSync(process.platform === 'win32' ? 'where' : 'which', [cmd], { stdio: 'ignore' });
  return r.status === 0;
}

function killTree(pid?: number) {
  if (!pid) return;
  try {
    if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore' });
    else process.kill(-pid, 'SIGKILL');
  } catch { /* already exited */ }
}

function exec(cmd: string, args: string[], opts: { cwd: string; stdin: string; timeoutMs: number }): Promise<{ stdout: string; stderr: string; code: number | null; timedOut: boolean; timeMs: number }> {
  return new Promise((resolve) => {
    const started = Date.now();
    const child = spawn(cmd, args, {
      cwd: opts.cwd,
      detached: process.platform !== 'win32',
      windowsHide: true,
      // Minimal environment — no app secrets are passed to student code
      env: {
        PATH: process.env.PATH || '', SystemRoot: process.env.SystemRoot || '', TEMP: opts.cwd, TMP: opts.cwd,
        HOME: opts.cwd, USERPROFILE: opts.cwd, PYTHONIOENCODING: 'utf-8', PYTHONDONTWRITEBYTECODE: '1',
      } as unknown as NodeJS.ProcessEnv,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = ''; let stderr = ''; let timedOut = false;
    child.stdout.on('data', (d) => { if (stdout.length < MAX_OUTPUT * 2) stdout += d; });
    child.stderr.on('data', (d) => { if (stderr.length < MAX_OUTPUT * 2) stderr += d; });
    const timer = setTimeout(() => { timedOut = true; killTree(child.pid); }, opts.timeoutMs);
    child.on('error', (e) => { clearTimeout(timer); resolve({ stdout, stderr: stderr + String(e.message), code: -1, timedOut, timeMs: Date.now() - started }); });
    child.on('close', (code) => { clearTimeout(timer); resolve({ stdout: clip(stdout), stderr: clip(stderr), code, timedOut, timeMs: Date.now() - started }); });
    child.stdin.on('error', () => { /* program exited before reading stdin */ });
    child.stdin.end(opts.stdin);
  });
}

/** A program written to a temporary folder and, where needed, compiled: ready to run many times. */
interface PreparedProgram {
  dir: string;
  cmd: string;
  args: string[];
  /** Extra wall-clock time for start-up (the JVM). */
  extraMs: number;
}

type Prepared = { ok: true; program: PreparedProgram } | { ok: false; result: RunResult };

const compileError = (stderr: string, code: number | null, timeMs = 0): RunResult =>
  ({ status: 'compile_error', stdout: '', stderr, exitCode: code, timeMs, message: stderr || 'Compilation failed' });
const internal = (message: string): RunResult => ({ status: 'internal_error', stdout: '', stderr: '', exitCode: null, timeMs: 0, message });

/** Java: the file is named after the public class (javac requires it); the class to run is that one, else the first class. */
function javaClasses(code: string): { file: string; main: string } {
  const plain = code.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ' ').replace(/"(?:\\.|[^"\\])*"/g, '""');
  const pub = plain.match(/\bpublic\s+(?:(?:final|abstract|strictfp)\s+)*class\s+([A-Za-z_$][\w$]*)/);
  const first = plain.match(/\bclass\s+([A-Za-z_$][\w$]*)/);
  const main = pub?.[1] || first?.[1] || 'Main';
  return { file: `${pub?.[1] || 'Main'}.java`, main };
}

/**
 * Writes the program once and checks or compiles it once: C, C++ and Java are compiled here,
 * and Python and JavaScript are checked for syntax errors, which are reported as compile errors.
 */
async function prepareLocal(i: Pick<RunInput, 'language' | 'code' | 'memoryMb'>): Promise<Prepared> {
  const dir = await mkdtemp(path.join(tmpdir(), 'eduverse-run-'));
  const isWin = process.platform === 'win32';
  const fail = async (result: RunResult): Promise<Prepared> => { await rm(dir, { recursive: true, force: true }).catch(() => {}); return { ok: false, result }; };
  try {
    if (i.language === 'python') {
      const py = exists('python3') && !isWin ? 'python3' : 'python';
      await writeFile(path.join(dir, 'main.py'), i.code);
      // Syntax check only (nothing runs, nothing is written)
      const c = await exec(py, ['-I', '-c', "import sys\nsrc=open('main.py','rb').read()\ncompile(src,'main.py','exec')"], { cwd: dir, stdin: '', timeoutMs: 10_000 });
      if (c.code !== 0) return fail(compileError(c.stderr, c.code, c.timeMs));
      return { ok: true, program: { dir, cmd: py, args: ['-I', 'main.py'], extraMs: 0 } };
    }
    if (i.language === 'javascript') {
      await writeFile(path.join(dir, 'main.js'), i.code);
      const c = await exec('node', ['--check', 'main.js'], { cwd: dir, stdin: '', timeoutMs: 10_000 });
      if (c.code !== 0) return fail(compileError(c.stderr, c.code, c.timeMs));
      return { ok: true, program: { dir, cmd: 'node', args: [`--max-old-space-size=${i.memoryMb}`, 'main.js'], extraMs: 0 } };
    }
    if (i.language === 'java') {
      if (!exists('javac')) return fail(internal('Java is not available: the javac compiler is not installed on this server.'));
      const { file, main } = javaClasses(i.code);
      await writeFile(path.join(dir, file), i.code);
      const c = await exec('javac', ['-encoding', 'UTF-8', '-d', '.', file], { cwd: dir, stdin: '', timeoutMs: 30_000 });
      if (c.timedOut) return fail(internal('Java compilation took too long.'));
      if (c.code !== 0) return fail(compileError(c.stderr || c.stdout, c.code, c.timeMs));
      // JVM start-up is not the student's time
      return { ok: true, program: { dir, cmd: 'java', args: [`-Xmx${i.memoryMb}m`, '-Xss64m', '-cp', '.', main], extraMs: 1500 } };
    }
    const compiler = i.language === 'cpp' ? 'g++' : 'gcc';
    if (!exists(compiler)) {
      return fail(internal(`${i.language === 'cpp' ? 'C++' : 'C'} is not available: the ${compiler} compiler is not installed on this server.`));
    }
    const src = i.language === 'cpp' ? 'main.cpp' : 'main.c';
    const bin = isWin ? 'main.exe' : 'main';
    await writeFile(path.join(dir, src), i.code);
    const c = await exec(compiler, [src, '-O2', '-o', bin, ...(i.language === 'cpp' ? ['-std=c++17'] : [])], { cwd: dir, stdin: '', timeoutMs: 20_000 });
    if (c.code !== 0) return fail(compileError(c.stderr, c.code));
    return { ok: true, program: { dir, cmd: path.join(dir, bin), args: [], extraMs: 0 } };
  } catch (err) {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
    throw err;
  }
}

/** Runs a prepared program once with this input. */
async function runPrepared(p: PreparedProgram, stdin: string, timeLimitSec: number): Promise<RunResult> {
  const timeoutMs = Math.max(500, timeLimitSec * 1000) + p.extraMs;
  const r = await exec(p.cmd, p.args, { cwd: p.dir, stdin, timeoutMs });
  if (r.timedOut) return { status: 'timeout', stdout: r.stdout, stderr: r.stderr, exitCode: null, timeMs: r.timeMs };
  if (r.code !== 0) return { status: 'runtime_error', stdout: r.stdout, stderr: r.stderr, exitCode: r.code, timeMs: r.timeMs };
  return { status: 'ok', stdout: r.stdout, stderr: r.stderr, exitCode: 0, timeMs: r.timeMs };
}

const cleanup = (p: PreparedProgram) => rm(p.dir, { recursive: true, force: true }).catch(() => {});

async function runLocal(i: RunInput): Promise<RunResult> {
  const prep = await prepareLocal(i);
  if (!prep.ok) return prep.result;
  try {
    return await runPrepared(prep.program, i.stdin, i.timeLimitSec);
  } finally {
    await cleanup(prep.program);
  }
}

// ------------------------------------------------------------
// Grading
// ------------------------------------------------------------

/** Compare outputs ignoring trailing whitespace on each line and trailing blank lines. */
export function outputsMatch(actual: string, expected: string) {
  const norm = (s: string) => s.replace(/\r\n/g, '\n').split('\n').map(l => l.replace(/\s+$/, '')).join('\n').replace(/\n+$/, '').trim();
  return norm(actual) === norm(expected);
}

export interface GradedCase extends TestCaseResult {
  stderr?: string;
  input?: string;
}

/**
 * Runs the program against each test case. Stops early on a compile error.
 * Locally the program is compiled (or syntax-checked) once and then run for every case.
 */
export async function gradeProgram(
  base: Omit<RunInput, 'stdin'>,
  cases: TestCase[],
): Promise<{ results: GradedCase[]; compileError?: string; internalError?: string }> {
  const compileFailed = (r: RunResult) => ({
    results: cases.map(c => ({
      testCaseId: c.id, passed: false, verdict: 'compilation_error' as Verdict, isHidden: c.isHidden,
      expectedOutput: c.isHidden ? undefined : c.expectedOutput, input: c.isHidden ? undefined : c.input,
    })),
    compileError: r.message || r.stderr,
  });

  let run: (stdin: string) => Promise<RunResult> = stdin => runProgram({ ...base, stdin });
  let prepared: PreparedProgram | null = null;
  if (activeEngine() === 'local') {
    let prep: Prepared;
    try {
      prep = await prepareLocal(base);
    } catch (err: any) {
      console.error('[code-runner:local]', err);
      return { results: [], internalError: `Code runner error: ${err?.message || err}` };
    }
    if (!prep.ok) {
      if (prep.result.status === 'compile_error') return compileFailed(prep.result);
      return { results: [], internalError: prep.result.message || 'Code runner error' };
    }
    prepared = prep.program;
    run = stdin => runPrepared(prep.program, stdin, base.timeLimitSec).catch((err: any): RunResult =>
      internal(`Code runner error: ${err?.message || err}`));
  }

  try {
    const results: GradedCase[] = [];
    for (const tc of cases) {
      const r = await run(tc.input);
      if (r.status === 'internal_error') return { results, internalError: r.message || 'Code runner error' };
      if (r.status === 'compile_error') return compileFailed(r);
      const verdict: Verdict = r.status === 'timeout' ? 'time_limit_exceeded'
        : r.status === 'runtime_error' ? 'runtime_error'
        : outputsMatch(r.stdout, tc.expectedOutput) ? 'accepted' : 'wrong_answer';
      results.push({
        testCaseId: tc.id, passed: verdict === 'accepted', verdict, isHidden: tc.isHidden,
        executionTime: r.timeMs / 1000,
        actualOutput: tc.isHidden ? undefined : r.stdout,
        expectedOutput: tc.isHidden ? undefined : tc.expectedOutput,
        input: tc.isHidden ? undefined : tc.input,
        stderr: tc.isHidden ? undefined : r.stderr.slice(0, 4000),
      });
    }
    return { results };
  } finally {
    if (prepared) await cleanup(prepared);
  }
}
