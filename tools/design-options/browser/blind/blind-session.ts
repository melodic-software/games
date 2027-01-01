import type { BlindAnswer, BlindReply, LetterPreference } from "../../core/blind-round.ts";

export function openBlindSession(start: BlindAnswer, changed: (answer: BlindAnswer) => void) {
  let answer = start;

  function change(different: Partial<BlindAnswer>): void {
    const changedAt = Math.max(Date.now(), answer.changedAt + 1);
    answer = { ...answer, ...different, changedAt };
    changed(answer);
  }
  const reply = (question: string, different: Partial<BlindReply>): void =>
    change({
      replies: answer.replies.map((one) => (one.id === question ? { ...one, ...different } : one)),
    });
  return {
    get now(): BlindAnswer {
      return answer;
    },
    replyTo: (question: string): BlindReply | undefined =>
      answer.replies.find(({ id }) => id === question),
    prefer: (question: string, preference: LetterPreference): void =>
      reply(question, { preference }),
    write: (question: string, words: string): void => reply(question, { words }),
    writeAboutAll: (words: string): void => change({ words }),
    finish: (): void => change({ isFinished: true }),
  };
}
export type BlindSession = ReturnType<typeof openBlindSession>;
