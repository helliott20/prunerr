import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { SecretInput } from '../SecretInput';
import { SECRET_MASK } from '@/lib/savedSecrets';

const field = () => screen.getByLabelText('API Key') as HTMLInputElement;

describe('SecretInput', () => {
  it('says that a key is saved without putting anything in the field', () => {
    render(<SecretInput id="key" label="API Key" value={SECRET_MASK} saved={SECRET_MASK} onValueChange={vi.fn()} />);
    expect(field().value).toBe('');
    expect(field().placeholder).toMatch(/saved/i);
  });

  it('replaces the key with what is typed, and goes back to the saved one when emptied', () => {
    const onValueChange = vi.fn();
    render(<SecretInput id="key" label="API Key" value="new" saved={SECRET_MASK} onValueChange={onValueChange} />);
    fireEvent.change(field(), { target: { value: 'newer' } });
    fireEvent.change(field(), { target: { value: '' } });
    expect(onValueChange.mock.calls).toEqual([['newer'], [SECRET_MASK]]);
  });

  it('offers to remove an optional one', () => {
    const onValueChange = vi.fn();
    render(<SecretInput id="key" label="API Key" value={SECRET_MASK} saved={SECRET_MASK} onValueChange={onValueChange} removeLabel="Remove" />);
    fireEvent.click(screen.getByText('Remove'));
    expect(onValueChange).toHaveBeenCalledWith('');
  });
});
