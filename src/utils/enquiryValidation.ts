/**
 * Shared enquiry validation logic & types.
 * Mirrors the exact rules enforced on the server in `server/enquiryStore.mjs`.
 */

export const ENQUIRY_PROGRAMME_OPTIONS = [
  { id: 'little-waves', label: "Children's swimming" },
  { id: 'the-first-stroke', label: 'Adult swimming' },
  { id: 'beyond-the-basics', label: 'Advanced or competitive training' },
  { id: 'aqua-zumba', label: 'Aqua Zumba' },
  { id: 'aquatic-fitness', label: 'Aquatic fitness' },
  { id: 'swim-together', label: "Couples' sessions" },
  { id: 'family-splash', label: 'Family sessions' },
  { id: 'recreational-swimming', label: 'Recreational swimming' },
  { id: 'not-sure', label: 'Not sure yet' },
] as const;

export type EnquiryProgrammeId = (typeof ENQUIRY_PROGRAMME_OPTIONS)[number]['id'];

export const EXPERIENCE_LEVEL_OPTIONS = [
  'Beginner',
  'Some experience',
  'Confident swimmer',
  'Advanced',
] as const;

export type ExperienceLevel = (typeof EXPERIENCE_LEVEL_OPTIONS)[number];

export const PREFERRED_SESSION_OPTIONS = [
  'Morning',
  'Afternoon',
  'Evening',
  'Flexible',
] as const;

export type PreferredSession = (typeof PREFERRED_SESSION_OPTIONS)[number];

export const COACHING_FORMAT_OPTIONS = [
  'Individual',
  'Small group',
  'Group',
  'Need guidance',
] as const;

export type CoachingFormatChoice = (typeof COACHING_FORMAT_OPTIONS)[number];

export interface EnquiryPayload {
  fullName: string;
  isChildEnquiry?: boolean;
  guardianName?: string;
  contactNumber: string;
  email?: string;
  learnerAge: string | number;
  programmeId: EnquiryProgrammeId;
  experienceLevel: ExperienceLevel;
  preferredSession: PreferredSession | '';
  preferredTimeWindow?: string;
  preferredCoachingFormat: CoachingFormatChoice;
  message?: string;
  clientSubmissionId: string;
}

export type EnquiryFieldName =
  | 'fullName'
  | 'guardianName'
  | 'contactNumber'
  | 'email'
  | 'learnerAge'
  | 'programmeId'
  | 'experienceLevel'
  | 'preferredSession'
  | 'preferredCoachingFormat'
  | 'message';

export type EnquiryValidationErrors = Partial<Record<EnquiryFieldName, string>>;

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const PROGRAMME_ID_SET = new Set<string>(ENQUIRY_PROGRAMME_OPTIONS.map((o) => o.id));
const EXPERIENCE_SET = new Set<string>(EXPERIENCE_LEVEL_OPTIONS);
const SESSION_SET = new Set<string>(PREFERRED_SESSION_OPTIONS);
const COACHING_SET = new Set<string>(COACHING_FORMAT_OPTIONS);

/**
 * Determines whether the Parent / Guardian Name field must be shown and required.
 */
export function requiresGuardian(
  programmeId: string,
  learnerAge: string | number | null | undefined,
  explicitChildFlag?: boolean
): boolean {
  if (explicitChildFlag) return true;
  if (programmeId === 'little-waves') return true;
  if (learnerAge !== null && learnerAge !== undefined && String(learnerAge).trim() !== '') {
    const parsed = Number(learnerAge);
    if (Number.isFinite(parsed) && parsed > 0 && parsed < 18) {
      return true;
    }
  }
  return false;
}

export function validateEnquiryPayload(payload: EnquiryPayload): EnquiryValidationErrors {
  const errors: EnquiryValidationErrors = {};

  const fullName = (payload.fullName ?? '').trim();
  if (fullName.length < 2 || fullName.length > 120) {
    errors.fullName = 'Please enter a full name between 2 and 120 characters.';
  }

  const ageRaw = String(payload.learnerAge ?? '').trim();
  const parsedAge = Number(ageRaw);
  const ageValid = ageRaw !== '' && Number.isInteger(parsedAge) && parsedAge >= 1 && parsedAge <= 100;
  if (!ageValid) {
    errors.learnerAge = 'Please enter the learner age as a whole number between 1 and 100.';
  }

  const needGuardian = requiresGuardian(
    payload.programmeId,
    ageValid ? parsedAge : payload.learnerAge,
    payload.isChildEnquiry
  );
  const guardianName = (payload.guardianName ?? '').trim();
  if (needGuardian && (guardianName.length < 2 || guardianName.length > 120)) {
    errors.guardianName = 'Please enter the parent or guardian name (2 to 120 characters) for a child enquiry.';
  }

  const contactRaw = (payload.contactNumber ?? '').trim();
  const digits = contactRaw.replace(/[\s\-()+]/g, '');
  if (!/^\d{10,15}$/.test(digits)) {
    errors.contactNumber = 'Please enter a valid contact number (10 to 15 digits).';
  }

  const email = (payload.email ?? '').trim();
  if (email.length > 0 && (email.length > 200 || !EMAIL_REGEX.test(email))) {
    errors.email = 'Please enter a valid email address or leave this field blank.';
  }

  if (!PROGRAMME_ID_SET.has(payload.programmeId)) {
    errors.programmeId = 'Please choose a programme of interest.';
  }

  if (!EXPERIENCE_SET.has(payload.experienceLevel)) {
    errors.experienceLevel = 'Please select the current swimming experience.';
  }

  if (!payload.preferredSession || !SESSION_SET.has(payload.preferredSession)) {
    errors.preferredSession = 'Please choose a preferred session (Morning, Afternoon, Evening, or Flexible).';
  }

  if (!COACHING_SET.has(payload.preferredCoachingFormat)) {
    errors.preferredCoachingFormat = 'Please choose a preferred coaching format.';
  }

  const message = (payload.message ?? '').trim();
  if (message.length > 1500) {
    errors.message = 'Message must be 1,500 characters or fewer.';
  }

  return errors;
}

export function createClientSubmissionId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `swm-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}
