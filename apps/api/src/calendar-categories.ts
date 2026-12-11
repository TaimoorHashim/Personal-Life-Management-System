import type { Prisma } from '@lifeos/db';

export const defaultCategories = [
  { name: 'Important day', color: '#c23064', kind: 'IMPORTANT' },
  { name: 'Personal event', color: '#7944cb', kind: 'PERSONAL' },
  { name: 'Work', color: '#2965be', kind: 'WORK' },
  { name: 'Study', color: '#117a88', kind: 'STUDY' },
  { name: 'Deadline', color: '#bb4b12', kind: 'DEADLINE' },
  { name: 'Goal milestone', color: '#346e35', kind: 'MILESTONE' },
  { name: 'Holiday', color: '#a06b12', kind: 'HOLIDAY' },
] satisfies Prisma.CalendarCategoryCreateWithoutUserInput[];
