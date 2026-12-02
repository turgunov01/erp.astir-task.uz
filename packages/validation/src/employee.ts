import { z } from 'zod'
import { listQuerySchema, uuidSchema } from './common'
import { passwordSchema } from './auth'

const EMPLOYMENT_TYPE = ['FULL_TIME', 'PART_TIME', 'FREELANCE', 'INTERN'] as const
const EMPLOYEE_STATUS = ['ACTIVE', 'ON_LEAVE', 'INACTIVE'] as const
const ROLE = [
  'OWNER', 'ADMIN', 'PRODUCER', 'PROJECT_MANAGER',
  'ART_DIRECTOR', 'ARTIST', 'CLIENT', 'FINANCE'
] as const

const optionalText = (max: number) => z.string().trim().max(max).optional().nullable()
  .transform(value => (value === '' ? null : value))

/**
 * Personal details the old system kept on staff: phones, address, level,
 * skills and the end of the trial period. Skills come as a list, or as one
 * comma-separated line from a plain text field.
 */
const employeeDetails = {
  phone: optionalText(40),
  phone2: optionalText(40),
  address: optionalText(300),
  level: optionalText(40),
  skills: z.union([z.array(z.string()), z.string(), z.null()]).optional()
    .transform(value => value === undefined
      ? undefined
      : [...new Set((Array.isArray(value) ? value : (value ?? '').split(','))
        .map(skill => skill.trim()).filter(Boolean))].slice(0, 20)),
  probationEndsAt: z.string()
    .refine(value => value === '' || !Number.isNaN(Date.parse(value)), 'i18n:common.validation.invalidDate')
    .optional().nullable()
    .transform(value => (value === undefined ? undefined : value ? value : null))
}

/**
 * Creating an employee also provisions the login it belongs to.
 *
 * The form picks a studio role, and its name becomes the position. Scripts
 * may still send a built-in role with a free-text position instead; one of
 * the two roles must be there, and without a studio role the position has
 * nothing to be taken from, so it must be sent.
 */
export const createEmployeeSchema = z.object({
  email: z.string().trim().toLowerCase().email('i18n:common.validation.invalidEmail'),
  firstName: z.string().trim().min(1).max(80),
  lastName: z.string().trim().min(1).max(80),
  password: z.string().min(8).max(128),
  role: z.enum(ROLE).optional(),
  /** A studio role; when set, the base role and the position come from it. */
  customRoleId: uuidSchema.optional().nullable(),

  departmentId: uuidSchema.optional().nullable(),
  position: z.string().trim().min(2).max(120).optional(),
  employmentType: z.enum(EMPLOYMENT_TYPE).default('FULL_TIME'),
  hourlyRate: z.coerce.number().min(0).max(100000).optional().nullable(),
  weeklyCapacityHours: z.coerce.number().int().min(1).max(80).default(40),
  status: z.enum(EMPLOYEE_STATUS).default('ACTIVE'),
  ...employeeDetails
}).superRefine((data, ctx) => {
  if (data.customRoleId) return
  if (!data.role) {
    ctx.addIssue({ code: 'custom', path: ['customRoleId'], message: 'i18n:common.validation.required' })
  }
  if (!data.position) {
    ctx.addIssue({ code: 'custom', path: ['position'], message: 'i18n:common.validation.required' })
  }
})
export type CreateEmployeeInput = z.infer<typeof createEmployeeSchema>

export const updateEmployeeSchema = z.object({
  /** A new login address; the person proves it with a code at the next login. */
  email: z.string().trim().toLowerCase().email('i18n:common.validation.invalidEmail').optional(),
  /** A password set for the person; they must replace it at the next login. */
  newPassword: passwordSchema.optional(),
  firstName: z.string().trim().min(1).max(80).optional(),
  lastName: z.string().trim().min(1).max(80).optional(),
  role: z.enum(ROLE).optional(),
  /** A studio role; picking one also makes its name the position. */
  customRoleId: uuidSchema.optional().nullable(),
  departmentId: uuidSchema.optional().nullable(),
  position: z.string().trim().min(2).max(120).optional(),
  employmentType: z.enum(EMPLOYMENT_TYPE).optional(),
  hourlyRate: z.coerce.number().min(0).max(100000).optional().nullable(),
  weeklyCapacityHours: z.coerce.number().int().min(1).max(80).optional(),
  status: z.enum(EMPLOYEE_STATUS).optional(),
  isActive: z.boolean().optional(),
  ...employeeDetails
})

export const employeeListQuerySchema = listQuerySchema.extend({
  departmentId: uuidSchema.optional(),
  status: z.enum(EMPLOYEE_STATUS).optional(),
  role: z.enum(ROLE).optional()
})
