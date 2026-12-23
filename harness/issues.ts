import type { ValidationIssue } from '@shared/dsl';
import type { z } from 'zod';

export const zodIssues = (error: z.ZodError): ValidationIssue[] =>
  error.issues.map((i) => ({ code: 'SCHEMA_ERROR', message: `${i.path.join('.') || '(root)'}: ${i.message}`, refs: [i.path.join('.')] }));
