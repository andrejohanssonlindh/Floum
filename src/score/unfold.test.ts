import { expect, it } from 'vitest';
import { unfold } from './unfold';

it('plays straight through without marks', () => {
  expect(unfold([{}, {}, {}])).toEqual([0, 1, 2]);
});

it('repeats from the start, or from the last repeat sign', () => {
  expect(unfold([{}, { repeatEnd: 2 }, {}, { repeatEnd: 2 }])).toEqual([0, 1, 0, 1, 2, 3, 2, 3]);
  expect(unfold([{}, { repeatStart: true }, { repeatEnd: 3 }])).toEqual([0, 1, 2, 1, 2, 1, 2]);
});

it('takes numbered endings', () => {
  expect(unfold([{}, { endings: [1, 2], repeatEnd: 2 }, { endings: [3] }, {}])).toEqual([0, 1, 0, 1, 0, 2, 3]);
});

it('goes back for D.C. al Fine without repeating again', () => {
  const flow = [{}, { endings: [1], repeatEnd: 2 }, { endings: [2], fine: true }, { daCapo: true }];
  expect(unfold(flow)).toEqual([0, 1, 0, 2, 3, 0, 2]);
});

it('goes back for D.S. al Coda', () => {
  expect(unfold([{}, { segno: true }, { toCoda: true }, { dalSegno: true }, { coda: true }])).toEqual([0, 1, 2, 3, 1, 2, 4]);
});
