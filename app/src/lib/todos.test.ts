// deno test --no-config app/src/lib/todos.test.ts
import { assertEquals } from 'jsr:@std/assert@1';

import { buildTodoList, summaryLine, type HomeworkRow, type TaskRow } from './todos.ts';

const TZ = 'Asia/Ho_Chi_Minh'; // UTC+7
const now = new Date('2026-12-22T05:00:00Z'); // Tue 12:00 local
const people = [
  { id: 'dad', nickname: 'Dad', color: null },
  { id: 'max', nickname: 'Max', color: null },
];
const task = (id: string, due_at: string | null, status = 'open', updated_at = '2026-12-20T00:00:00Z'): TaskRow => ({
  id, title: id, due_at, status, owner_id: 'dad', updated_at,
});
const hw = (id: string, due_date: string, status = 'todo', updated_at = '2026-12-20T00:00:00Z'): HomeworkRow => ({
  id, subject: id, description: null, due_date, status, member_id: 'max', updated_at,
});

Deno.test('to-dos: overdue, due today and undated are shown; later ones are not', () => {
  const list = buildTodoList(
    [
      task('later', '2026-12-24T03:00:00Z'),
      task('undated', null),
      task('overdue', '2026-12-20T03:00:00Z'),
      task('today-9am', '2026-12-22T02:00:00Z'), // 09:00 local
      task('today-any', '2026-12-22T16:59:00Z'), // 23:59 local = "some time today"
    ],
    [],
    people,
    now,
    TZ,
    'en-US',
  );
  assertEquals(list.map((i) => i.id), ['overdue', 'today-9am', 'today-any', 'undated']);
  assertEquals(list.map((i) => i.due), ['overdue', '9:00 AM', 'today', null]);
  assertEquals(list[0].overdue, true);
});

Deno.test('ticked off today stays (crossed out, last); ticked earlier is gone', () => {
  const list = buildTodoList(
    [task('done-today', null, 'done', '2026-12-22T01:00:00Z'), task('done-before', null, 'done', '2026-12-21T01:00:00Z'), task('open', null)],
    [],
    people,
    now,
    TZ,
  );
  assertEquals(list.map((i) => [i.id, i.done]), [['open', false], ['done-today', true]]);
});

Deno.test('homework due today or tomorrow (or overdue) is shown, with who it is for', () => {
  const list = buildTodoList([], [hw('Maths', '2026-12-25'), hw('Spelling', '2026-12-23'), hw('Reading', '2026-12-22'), hw('Old', '2026-12-19')], people, now, TZ);
  assertEquals(list.map((i) => [i.title, i.due]), [['Old', 'overdue'], ['Reading', 'due today'], ['Spelling', 'due tomorrow']]);
  assertEquals(list[0].who?.nickname, 'Max');
});

Deno.test('summary line for the morning card', () => {
  const list = buildTodoList([task('a', null), task('b', null)], [hw('Spelling', '2026-12-23'), hw('Maths', '2026-12-23')], people, now, TZ);
  assertEquals(summaryLine(3, list, 'dad', true), '3 events · 2 to-dos · Max: Spelling due tomorrow +1 more');
  assertEquals(summaryLine(1, list, 'max', false), '1 event · 2 to-dos · Spelling due tomorrow +1 more');
  assertEquals(summaryLine(0, [], 'dad', true), 'No events · nothing to do');
  const allDone = buildTodoList([task('a', null, 'done', '2026-12-22T01:00:00Z')], [], people, now, TZ);
  assertEquals(summaryLine(2, allDone, 'dad', true), '2 events · everything ticked off 🎉');
});

Deno.test("a helper's unapproved to-do waits for a parent: shown last among open items, not overdue, not counted", () => {
  const list = buildTodoList(
    [task('approved', null), { ...task('asked', '2026-12-20T03:00:00Z'), approved: false }],
    [],
    people,
    now,
    TZ,
  );
  assertEquals(list.map((i) => [i.id, i.pending, i.due, i.overdue]), [
    ['approved', false, null, false],
    ['asked', true, 'waiting for a parent', false],
  ]);
  assertEquals(summaryLine(0, list, 'dad', false), 'No events · 1 to-do');
});
