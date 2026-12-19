'use server';

/**
 * One request per student list page. Next.js runs a page's server actions one after another,
 * so three separate calls meant three waits; here the queries run in parallel on the server.
 */
import { listQuizzesAction, getMyQuizAttemptsAction, getMyGrantsAction, listCodingExamsAction, type Auth } from './assessments-actions';
import { getMyExamStatusAction } from './exam-session-actions';

export async function getStudentQuizzesPageAction(auth: Auth) {
  const [list, attempts, grants] = await Promise.all([
    listQuizzesAction(auth),
    getMyQuizAttemptsAction(auth),
    getMyGrantsAction(auth, 'quiz'),
  ]);
  return { list, attempts, grants };
}

export async function getStudentCodingExamsPageAction(auth: Auth) {
  const [list, grants, status] = await Promise.all([
    listCodingExamsAction(auth),
    getMyGrantsAction(auth, 'coding'),
    getMyExamStatusAction(auth, 'coding'),
  ]);
  return { exams: list.success ? list.data : [], grants, status };
}
