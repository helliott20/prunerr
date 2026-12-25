import type { TFunction } from 'i18next';
import { AuthError, MIN_PASSWORD_LENGTH } from '@/services/auth';

export function authErrorMessage(error: unknown, t: TFunction<'auth'>): string {
  switch (error instanceof AuthError ? error.code : '') {
    case 'WRONG_PASSWORD':
      return t('errors.wrongPassword', 'That password is wrong.');
    case 'INVALID_PASSWORD':
      return t('errors.tooShort', 'Use at least {{min}} characters.', { min: MIN_PASSWORD_LENGTH });
    case 'INVALID_SETUP_CODE':
      return t('errors.wrongCode', 'That setup code is wrong. Check the Prunerr container log.');
    case 'TOO_MANY_ATTEMPTS':
      return t('errors.tooMany', 'Too many attempts. Wait a few minutes and try again.');
    case 'ALREADY_SET_UP':
      return t('errors.alreadySetUp', 'A password has already been set. Reload the page to sign in.');
    case 'INVALID_NETWORK':
      return t('errors.invalidNetwork', 'Use addresses or networks like 192.168.1.0/24, separated by commas.');
    case 'UNREACHABLE':
      return t('errors.unreachable', 'Prunerr is not responding. Check that it is running.');
    default:
      return t('errors.unknown', 'Something went wrong. Try again.');
  }
}
