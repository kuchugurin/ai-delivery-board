// A question of an agent to the human: what may be asked, who answers, and what stays on the card.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import Ajv2020 from 'ajv/dist/2020';
import { beforeEach, describe, expect, it } from 'vitest';
import { LIMITS, answerQuestion, askQuestion, createCard, decisionsOf, emptyBoard, moveCard, openQuestions, shelveCard, validateBoard, withdrawQuestion } from '../src/domain/board';
import type { Board, Gate } from '../src/domain/board';
import { AGENT, HUMAN } from './helpers';

const NOW = '2026-10-20T12:00:00+03:00';
const LATER = '2026-10-20T14:03:00+03:00';
const CODEX: Gate = { ...AGENT, name: 'Codex' };
const Q = { question: 'Which font goes first?', options: ['The brand one', 'A system one'], advice: 2 };

let b: Board;
beforeEach(() => {
  b = emptyBoard();
  createCard(b, { title: 'Fonts', criteria: ['fast'] }, NOW);
});
const card = () => b.cards[0];
const code = (run: () => unknown): string => {
  try {
    run();
  } catch (e) {
    return (e as { code: string }).code;
  }
  return 'done';
};

describe('asking', () => {
  it('an agent asks, and the question waits on the card under its name', () => {
    askQuestion(b, 'K-001', Q, NOW, CODEX);
    expect(openQuestions(card())).toEqual([{ id: 1, text: Q.question, options: Q.options, advice: 2, at: NOW, asked_by: 'Codex' }]);
    expect(validateBoard(b)).toEqual([]);
  });

  it('a human does not ask agents this way', () => {
    expect(code(() => askQuestion(b, 'K-001', Q, NOW, HUMAN))).toBe('agent_only');
  });

  it.each([
    ['no text', { ...Q, question: ' ' }, 'invalid_question'],
    ['a long one', { ...Q, question: 'x'.repeat(LIMITS.question + 1) }, 'question_too_long'],
    ['no options', { question: Q.question }, 'invalid_options'],
    ['one option is not a choice', { ...Q, options: ['Yes'], advice: 1 }, 'invalid_options'],
    ['too many', { ...Q, options: ['1', '2', '3', '4', '5'] }, 'invalid_options'],
    ['the same twice', { ...Q, options: ['Yes', 'yes '] }, 'invalid_options'],
    ['an empty one', { ...Q, options: ['Yes', ''] }, 'invalid_options'],
    ['a long option', { ...Q, options: ['Yes', 'x'.repeat(LIMITS.option + 1)] }, 'option_too_long'],
    ['advice past the list', { ...Q, advice: 3 }, 'invalid_advice'],
  ])('refused: %s', (_, asked, expected) => {
    expect(code(() => askQuestion(b, 'K-001', asked, NOW, CODEX))).toBe(expected);
    expect(card().questions).toBeUndefined();
  });

  it('only a few wait at once; an answered one makes room', () => {
    for (let i = 0; i < LIMITS.openQuestions; i++) askQuestion(b, 'K-001', Q, NOW, CODEX);
    expect(code(() => askQuestion(b, 'K-001', Q, NOW, CODEX))).toBe('too_many_questions');
    answerQuestion(b, 'K-001', 2, 'The brand one', LATER, HUMAN);
    askQuestion(b, 'K-001', Q, NOW, CODEX);
    expect(openQuestions(card()).map((q) => q.id)).toEqual([1, 3, 4]);
  });
});

describe('answering', () => {
  beforeEach(() => void askQuestion(b, 'K-001', Q, NOW, CODEX));

  it('the human answers: it stays on the card, and the agent finds it in the journal', () => {
    answerQuestion(b, 'K-001', 1, 'A system one', LATER, HUMAN);
    expect(openQuestions(card())).toEqual([]);
    expect(decisionsOf(card())[0]).toMatchObject({ answer: 'A system one', answered_by: null, closed_at: LATER });
    expect(b.journal[0]).toMatchObject({ id: 'J-1', card: 'K-001', kind: 'answer', from: 'inbox', to: 'inbox', reason: 'A system one' });
    expect(b.journal[0].text).toBe('20.10.2026 14:03 - K-001 (Fonts): "Which font goes first?" - "A system one"');
    expect(validateBoard(b)).toEqual([]);
  });

  it('own words do as well as an option; nothing does not', () => {
    expect(code(() => answerQuestion(b, 'K-001', 1, ' ... ', LATER, HUMAN))).toBe('answer_required');
    expect(code(() => answerQuestion(b, 'K-001', 1, 'x'.repeat(LIMITS.word + 1), LATER, HUMAN))).toBe('answer_too_long');
    answerQuestion(b, 'K-001', 1, 'Neither, ask the designer', LATER, HUMAN);
    expect(decisionsOf(card())[0].answer).toBe('Neither, ask the designer');
  });

  it('what an agent writes is a quote under its name, and no word of the human in the journal', () => {
    answerQuestion(b, 'K-001', 1, 'take the system one', LATER, CODEX);
    expect(decisionsOf(card())[0]).toMatchObject({ answer: 'take the system one', answered_by: 'Codex' });
    expect(b.journal).toEqual([]);
  });

  it('a closed question is not answered again, and an unknown one not at all', () => {
    answerQuestion(b, 'K-001', 1, 'A system one', LATER, HUMAN);
    expect(code(() => answerQuestion(b, 'K-001', 1, 'The brand one', LATER, CODEX))).toBe('question_closed');
    expect(code(() => withdrawQuestion(b, 'K-001', 1, 'not needed', LATER, CODEX))).toBe('question_closed');
    expect(code(() => answerQuestion(b, 'K-001', 7, 'The brand one', LATER, HUMAN))).toBe('question_not_found');
    expect(decisionsOf(card())[0].answer).toBe('A system one');
  });

  it('an agent takes its question back with a reason; it is no decision', () => {
    expect(code(() => withdrawQuestion(b, 'K-001', 1, '', LATER, CODEX))).toBe('reason_required');
    expect(code(() => withdrawQuestion(b, 'K-001', 1, 'x', LATER, HUMAN))).toBe('agent_only');
    withdrawQuestion(b, 'K-001', 1, 'The font is gone', LATER, CODEX);
    expect(openQuestions(card())).toEqual([]);
    expect(decisionsOf(card())).toEqual([]);
    expect(card().questions?.[0].withdrawn).toBe('The font is gone');
    expect(validateBoard(b)).toEqual([]);
  });

  it('an open question closes no stage', () => {
    moveCard(b, 'K-001', 'build', null, LATER, CODEX);
    expect(card().stage).toBe('build');
  });
});

it('the schema and the check of the file agree about questions', () => {
  const validate = new Ajv2020({ allErrors: true, strict: false }).compile(JSON.parse(readFileSync(resolve(__dirname, '../docs/board.schema.json'), 'utf8')));
  for (let i = 0; i < 3; i++) askQuestion(b, 'K-001', Q, NOW, CODEX);
  answerQuestion(b, 'K-001', 1, 'A system one', LATER, HUMAN);
  withdrawQuestion(b, 'K-001', 2, 'The font is gone', LATER, CODEX);
  const good = JSON.parse(JSON.stringify(b));
  validate(good);
  expect(validate.errors ?? []).toEqual([]);
  const { id, text, options, at, asked_by } = good.cards[0].questions[2];
  const open = { id, text, options, at, asked_by };
  for (const bad of [
    { ...open, options: ['one'] },
    { ...open, answer: 'x' },
    { ...open, closed_at: NOW },
    { ...open, closed_at: NOW, answer: 'x' },
    { ...open, closed_at: NOW, answer: 'x', answered_by: null, withdrawn: 'y' },
    { ...open, id: 0 },
  ]) {
    const file = structuredClone(good);
    file.cards[0].questions = [bad];
    expect(validate(file), JSON.stringify(bad)).toBe(false);
    expect(validateBoard(file), JSON.stringify(bad)).toHaveLength(1);
  }
});

it('a question goes with its card off the board, and is not answered there', () => {
  askQuestion(b, 'K-001', Q, NOW, CODEX);
  shelveCard(b, 'K-001', 'trash', 'not now', LATER, HUMAN);
  expect(b.trash[0].questions).toHaveLength(1);
  expect(code(() => answerQuestion(b, 'K-001', 1, 'x', LATER, HUMAN))).toBe('card_shelved');
});
