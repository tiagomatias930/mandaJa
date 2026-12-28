'use strict';

// Métodos de levantamento disponíveis para os utilizadores.
const WITHDRAWAL_METHODS = [
  'Multicaixa Express',
  'PayPay',
  'Unitel Money',
  'Afrimoney',
];

const DEFAULT_WITHDRAWAL_METHOD = WITHDRAWAL_METHODS[0];

// Configuração de depósitos via Entidade e Referência / QR Code.
const DAILY_DEPOSIT_LIMIT = 25000;
const EKWANZA_QR_PATH = '/ekwanza-qr.png';
const DEPOSIT_ENTITY = '10116';
const DEPOSIT_REFERENCE = '975936506';
const DEPOSIT_METHOD_LABEL = 'Entidade e Referência';

module.exports = {
  WITHDRAWAL_METHODS,
  DEFAULT_WITHDRAWAL_METHOD,
  DAILY_DEPOSIT_LIMIT,
  EKWANZA_QR_PATH,
  DEPOSIT_ENTITY,
  DEPOSIT_REFERENCE,
  DEPOSIT_METHOD_LABEL,
};
