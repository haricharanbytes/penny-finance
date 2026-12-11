import test from 'node:test';
import assert from 'node:assert/strict';
import {
  changeLocalPassword,
  getLocalRecoveryOptions,
  registerLocalAccount,
  resetLocalAccountsForTests,
  resetLocalPassword,
  updateLocalRecoverySettings,
  verifyLocalLogin,
} from './localAuth.ts';

test('local Web Crypto auth verifies default charan credential and rejects wrong passwords', async () => {
  resetLocalAccountsForTests();
  const ok = await verifyLocalLogin('charan', 'Alder@25');
  assert.equal(ok.ok, true);
  assert.equal(ok.username, 'charan');

  const bad = await verifyLocalLogin('charan', 'WrongPassword#1');
  assert.equal(bad.ok, false);
});

test('local Web Crypto auth supports creating an account, logging in, resetting password, and changing password', async () => {
  resetLocalAccountsForTests();

  const reg = await registerLocalAccount({
    username: 'meera.fin',
    password: 'MeeraPassword#1',
    displayName: 'Meera',
    recoveryQuestion: 'What city were you born in?',
    recoveryAnswer: 'Chennai',
  });
  assert.equal(reg.ok, true);
  assert.ok(reg.recoveryCode?.startsWith('ALDER-'));

  // Duplicate rejected
  const dup = await registerLocalAccount({
    username: 'MEERA.FIN',
    password: 'AnotherPassword#1',
  });
  assert.equal(dup.ok, false);

  // Sign in succeeds
  assert.equal((await verifyLocalLogin('meera.fin', 'MeeraPassword#1')).ok, true);
  assert.equal((await verifyLocalLogin('meera.fin', 'WrongPass#1')).ok, false);

  // Recovery options
  const opts = getLocalRecoveryOptions('meera.fin');
  assert.equal(opts.found, true);
  assert.equal(opts.hasSecurityQuestion, true);
  assert.equal(opts.recoveryQuestion, 'What city were you born in?');

  // Reset via security question
  const reset1 = await resetLocalPassword({
    username: 'meera.fin',
    method: 'question',
    recoveryAnswer: '  chennai ',
    newPassword: 'MeeraPassword#2',
  });
  assert.equal(reset1.ok, true);
  assert.equal((await verifyLocalLogin('meera.fin', 'MeeraPassword#1')).ok, false);
  assert.equal((await verifyLocalLogin('meera.fin', 'MeeraPassword#2')).ok, true);

  // Reset via recovery code
  const reset2 = await resetLocalPassword({
    username: 'meera.fin',
    method: 'code',
    recoveryCode: reg.recoveryCode!,
    newPassword: 'MeeraPassword#3',
  });
  assert.equal(reset2.ok, true);
  assert.equal((await verifyLocalLogin('meera.fin', 'MeeraPassword#3')).ok, true);

  // Change password & update recovery settings
  assert.equal((await changeLocalPassword('meera.fin', 'MeeraPassword#3', 'MeeraPassword#4')).ok, true);
  assert.equal((await verifyLocalLogin('meera.fin', 'MeeraPassword#4')).ok, true);

  const recUpdate = await updateLocalRecoverySettings('meera.fin', {
    currentPassword: 'MeeraPassword#4',
    regenerateRecoveryCode: true,
  });
  assert.equal(recUpdate.ok, true);
  assert.ok(recUpdate.recoveryCode?.startsWith('ALDER-'));
});
