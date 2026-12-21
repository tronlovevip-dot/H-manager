import assert from 'node:assert/strict';
import test from 'node:test';
import {
  __resetHardwareBackRegistryForTests,
  BACK_PRIORITY_MODAL,
  BACK_PRIORITY_ROUTE,
  BACK_PRIORITY_SUBVIEW,
  dispatchHardwareBackNavigation,
  registerHardwareBackHandler,
} from './hardwareBackNavigation';

test('dispatchHardwareBackNavigation returns false when no handlers are active', () => {
  __resetHardwareBackRegistryForTests();
  assert.equal(dispatchHardwareBackNavigation(), false);
});

test('priority order executes modal -> subview -> route in strict LIFO order', () => {
  __resetHardwareBackRegistryForTests();
  const calls: string[] = [];

  const offRoute = registerHardwareBackHandler(() => {
    calls.push('route');
  }, BACK_PRIORITY_ROUTE);
  const offSubview = registerHardwareBackHandler(() => {
    calls.push('subview');
  }, BACK_PRIORITY_SUBVIEW);
  const offModal1 = registerHardwareBackHandler(() => {
    calls.push('modal1');
  }, BACK_PRIORITY_MODAL);
  const offModal2 = registerHardwareBackHandler(() => {
    calls.push('modal2');
  }, BACK_PRIORITY_MODAL);

  assert.equal(dispatchHardwareBackNavigation(), true);
  assert.deepEqual(calls, ['modal2']);

  offModal2();
  assert.equal(dispatchHardwareBackNavigation(), true);
  assert.deepEqual(calls, ['modal2', 'modal1']);

  offModal1();
  assert.equal(dispatchHardwareBackNavigation(), true);
  assert.deepEqual(calls, ['modal2', 'modal1', 'subview']);

  offSubview();
  assert.equal(dispatchHardwareBackNavigation(), true);
  assert.deepEqual(calls, ['modal2', 'modal1', 'subview', 'route']);

  offRoute();
  assert.equal(dispatchHardwareBackNavigation(), false);
});

test('returning false from a handler delegates back press to the next lower handler', () => {
  __resetHardwareBackRegistryForTests();
  const calls: string[] = [];

  const offRoute = registerHardwareBackHandler(() => {
    calls.push('route');
  }, BACK_PRIORITY_ROUTE);
  const offModal = registerHardwareBackHandler(() => {
    calls.push('modal-skip');
    return false;
  }, BACK_PRIORITY_MODAL);

  assert.equal(dispatchHardwareBackNavigation(), true);
  assert.deepEqual(calls, ['modal-skip', 'route']);

  offModal();
  offRoute();
});
