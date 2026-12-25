import type { FormHTMLAttributes } from 'react';

interface PasswordFormProps extends FormHTMLAttributes<HTMLFormElement> {
  id: string;
}

/**
 * A form that password managers can fill and save from. Follows
 * https://www.1password.dev/web/compatible-website-design: Prunerr has no user
 * names, so a hidden one names the login, and `post` keeps the password out of
 * the address should the form ever be sent without our script.
 */
export function PasswordForm({ id, children, ...props }: PasswordFormProps) {
  return (
    <form id={id} name={id} method="post" {...props}>
      <input
        id={`${id}-username`}
        name="username"
        type="text"
        autoComplete="username"
        value="prunerr"
        readOnly
        aria-hidden
        tabIndex={-1}
        style={{ display: 'none' }}
      />
      {children}
    </form>
  );
}
