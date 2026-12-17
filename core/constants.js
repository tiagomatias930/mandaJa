'use strict';

// Métodos de levantamento disponíveis para os utilizadores.
const WITHDRAWAL_METHODS = [
  'Multicaixa Express',
  'PayPay',
  'Unitel Money',
  'Afrimoney',
];

const DEFAULT_WITHDRAWAL_METHOD = WITHDRAWAL_METHODS[0];

module.exports = { WITHDRAWAL_METHODS, DEFAULT_WITHDRAWAL_METHOD };
