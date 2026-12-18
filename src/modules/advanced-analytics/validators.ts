import { z } from 'zod';
import { AUTOMATION_ACTION_MODES, AUTOMATION_RULE_TYPES } from './types';

export const CreateAutomationRuleSchema = z.object({
  name: z.string().trim().min(3, 'Rule name is required').max(120),
  ruleType: z.enum(AUTOMATION_RULE_TYPES),
  daysThreshold: z.number().int().min(0).max(90).default(3),
  actionMode: z.enum(AUTOMATION_ACTION_MODES).default('in_app_notification'),
  isActive: z.boolean().default(true),
});

export const UpdateAutomationRuleSchema = z.object({
  daysThreshold: z.number().int().min(0).max(90).optional(),
  actionMode: z.enum(AUTOMATION_ACTION_MODES).optional(),
  isActive: z.boolean().optional(),
});
