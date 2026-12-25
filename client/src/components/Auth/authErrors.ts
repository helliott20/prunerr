import type { TFunction } from 'i18next';
import { AuthError, MIN_PASSWORD_LENGTH } from '@/services/auth';

export function authErrorMessage(error: unknown, t: TFunction<'auth'>): string {
  switch (error instanceof AuthError ? error.code : '') {
    case 'WRONG_PASSWORD':
      return t('errors.wrongPassword', 'That password is wrong.');
    case 'INVALID_PASSWORD':
      return t('errors.tooShort', 'Use at least {{min}} characters.', { min: MIN_PASSWORD_LENGTH });
    case 'SETUP_NOT_ALLOWED':
      return t('errors.setupClosed', 'Prunerr can’t be set up from here any more. Reload the page to see what to do.');
    case 'TOO_MANY_ATTEMPTS':
      return t('errors.tooMany', 'Too many attempts. Wait a few minutes and try again.');
    case 'ALREADY_SET_UP':
      return t('errors.alreadySetUp', 'A password has already been set. Reload the page to sign in.');
    case 'INVALID_NETWORK':
      return t('errors.invalidNetwork', 'Use networks like 192.168.1.0/24 or names like prunerr.example.com, separated by commas.');
    case 'UNREACHABLE':
      return t('errors.unreachable', 'Prunerr is not responding. Check that it is running.');
    default:
      return t('errors.unknown', 'Something went wrong. Try again.');
  }
}
