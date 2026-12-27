'use strict';

// Métodos de levantamento disponíveis para os utilizadores.
const WITHDRAWAL_METHODS = [
  'Multicaixa Express',
  'PayPay',
  'Unitel Money',
  'Afrimoney',
];

const DEFAULT_WITHDRAWAL_METHOD = WITHDRAWAL_METHODS[0];

// Configuração de depósitos via e-Kwanza (QR Code).
const DAILY_DEPOSIT_LIMIT = 25000;
const EKWANZA_QR_PATH = '/ekwanza-qr.png';
const DEPOSIT_METHOD_LABEL = 'Pagamento por QR Code';

module.exports = {
  WITHDRAWAL_METHODS,
  DEFAULT_WITHDRAWAL_METHOD,
  DAILY_DEPOSIT_LIMIT,
  EKWANZA_QR_PATH,
  DEPOSIT_METHOD_LABEL,
};
