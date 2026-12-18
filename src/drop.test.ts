import { DROP_REACH, groupsUnderPointer } from './drop'

const left = { index: 0, places: [{ x: -200, y: 0 }, { x: -160, y: 40 }, { x: -240, y: 40 }] };
const right = { index: 1, places: [{ x: 300, y: 0 }, { x: 340, y: 40 }, { x: 260, y: 40 }] };

test('a pointer inside a group picks that group', () => {
  expect(groupsUnderPointer({ x: -200, y: 20 }, [left, right])).toEqual([0]);
  expect(groupsUnderPointer({ x: 300, y: 20 }, [left, right])).toEqual([1]);
});

test('a pointer far from everything picks nothing', () => {
  expect(groupsUnderPointer({ x: 0, y: -400 }, [left, right])).toEqual([]);
});

test('a pointer just outside a group still counts, so the drop is not pixel-perfect', () => {
  const centre = { x: -200, y: 80 / 3 };
  const justOutside = { x: centre.x, y: centre.y + 40 + DROP_REACH - 5 };

  expect(groupsUnderPointer(justOutside, [left, right])).toEqual([0]);
});

test('between two groups, the nearer one wins', () => {
  // Two groups close enough that one point is within reach of both.
  const a = { index: 0, places: [{ x: 0, y: 0 }, { x: 40, y: 0 }, { x: 20, y: 40 }] };
  const b = { index: 1, places: [{ x: 120, y: 0 }, { x: 160, y: 0 }, { x: 140, y: 40 }] };

  expect(groupsUnderPointer({ x: 50, y: 15 }, [a, b])).toEqual([0]);
  expect(groupsUnderPointer({ x: 110, y: 15 }, [a, b])).toEqual([1]);
});

test('no groups means nothing to drop onto', () => {
  expect(groupsUnderPointer({ x: 0, y: 0 }, [])).toEqual([]);
});

test('two groups sitting on the same spot are both picked', () => {
  // Piano, guitar and violin are music and they are sound: two groups with the
  // same middle, and taking the first put the second out of reach for good.
  const twin = { index: 1, places: left.places };

  expect(groupsUnderPointer({ x: -200, y: 20 }, [left, twin])).toEqual([0, 1]);
});

test('a group with nobody left on the board does not pull the drop', () => {
  expect(groupsUnderPointer({ x: 0, y: 0 }, [{ index: 0, places: [] }])).toEqual([]);
});
