export const BOOTSTRAP_ADMIN_EMAILS = [
  'chundurusaravanasai34@gmail.com',
  'chnb137@gmail.com',
] as const;

export const PREAUTHORIZED_TEACHER_EMAILS = [
  'smeeravali27@gmail.com',
  'chnb137@gmail.com',
] as const;

const BOOTSTRAP_ADMIN_SET = new Set<string>(BOOTSTRAP_ADMIN_EMAILS);
const PREAUTHORIZED_TEACHER_SET = new Set<string>(PREAUTHORIZED_TEACHER_EMAILS);

export function isBootstrapAdminEmail(email: string | null | undefined): boolean {
  return Boolean(email && BOOTSTRAP_ADMIN_SET.has(email.trim().toLowerCase()));
}

export function isPreauthorizedTeacherEmail(email: string | null | undefined): boolean {
  return Boolean(email && PREAUTHORIZED_TEACHER_SET.has(email.trim().toLowerCase()));
}

export function formatTeacherDisplayName(email: string, googleDisplayName?: string | null): string {
  const cleanDisplay = (googleDisplayName || '').trim();
  if (cleanDisplay.length >= 2) {
    return cleanDisplay.slice(0, 80);
  }
  const local = email.split('@')[0]?.replace(/[._-]+/g, ' ').trim() || '';
  if (local.length >= 2) {
    return local.slice(0, 80);
  }
  return 'KVSR Faculty';
}

export type GoogleStaffAction =
  | 'login_existing'
  | 'switch_to_teacher'
  | 'switch_to_admin'
  | 'create_teacher'
  | 'create_admin';

export interface GoogleStaffPlan {
  allowed: boolean;
  action?: GoogleStaffAction;
  resolvedRole?: 'admin' | 'teacher';
  error?: string;
}

export function resolveGoogleStaffRoleChoice(params: {
  email: string;
  expectedRole: 'admin' | 'teacher';
  existingRole?: 'admin' | 'teacher' | 'student' | null;
  hasStaffInvite?: boolean;
}): GoogleStaffPlan {
  const emailLower = (params.email || '').trim().toLowerCase();
  const isOwnerAdmin = isBootstrapAdminEmail(emailLower);
  const isPreauthTeacher = isPreauthorizedTeacherEmail(emailLower);

  if (params.existingRole === 'student') {
    return {
      allowed: false,
      error: 'Student accounts must sign in using Student ID & Password.',
    };
  }

  if (params.existingRole === 'admin') {
    if (params.expectedRole === 'teacher' && isPreauthTeacher) {
      return { allowed: true, action: 'switch_to_teacher', resolvedRole: 'teacher' };
    }
    return { allowed: true, action: 'login_existing', resolvedRole: 'admin' };
  }

  if (params.existingRole === 'teacher') {
    if (params.expectedRole === 'admin') {
      if (isOwnerAdmin) {
        return { allowed: true, action: 'switch_to_admin', resolvedRole: 'admin' };
      }
      return {
        allowed: false,
        error: 'This account is registered as teacher, not College Admin.',
      };
    }
    return { allowed: true, action: 'login_existing', resolvedRole: 'teacher' };
  }

  // First-time Google sign-in provisioning
  if (params.expectedRole === 'teacher') {
    if (isPreauthTeacher || params.hasStaffInvite) {
      return { allowed: true, action: 'create_teacher', resolvedRole: 'teacher' };
    }
    if (isOwnerAdmin) {
      return { allowed: true, action: 'create_admin', resolvedRole: 'admin' };
    }
  } else {
    // expectedRole === 'admin'
    if (isOwnerAdmin) {
      return { allowed: true, action: 'create_admin', resolvedRole: 'admin' };
    }
    if (isPreauthTeacher || params.hasStaffInvite) {
      return {
        allowed: false,
        error: `${emailLower} is registered as a Faculty / Teacher account. Select "Faculty / Teacher" above and Continue with Google.`,
      };
    }
  }

  return {
    allowed: false,
    error:
      'This Google account is not registered as KVSR College Admin or invited Faculty. Ask your College Admin to add your email in Batches & Faculty.',
  };
}

export function emailToStaffInviteId(email: string): string {
  const clean = email.trim().toLowerCase();
  let hex = '';
  for (let i = 0; i < clean.length; i += 1) {
    hex += clean.charCodeAt(i).toString(16).padStart(2, '0');
  }
  return `inv_${hex.slice(0, 120)}`;
}
