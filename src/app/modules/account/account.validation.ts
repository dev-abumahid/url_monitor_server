import z from 'zod';

const email = z.email('A valid email address is required').trim().toLowerCase();
const password = z
  .string('Password is required.')
  .min(8, 'Password must be at least 8 characters long')
  .max(72, 'Password must be at most 72 characters long');

const sign_in = z.object({
  email,
  password: z
    .string('Password is required.')
    .min(1, 'Password is required.')
    .max(128, 'Password must be at most 128 characters long'),
});

const change_password = z.object({
  oldPassword: z.string('Old Password is required').min(1, 'Old Password is required'),
  newPassword: password,
});

export const account_validation = {
  email,
  password,
  sign_in,
  change_password,
};
