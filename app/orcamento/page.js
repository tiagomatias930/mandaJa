import { Plus_Jakarta_Sans } from 'next/font/google';
import './orcamento.css';
import OrcamentoApp from './OrcamentoApp';

const jakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700', '800'],
  variable: '--font-jakarta',
});

export const metadata = {
  title: 'MandaJá Orçamento — Envelopes, Poupança e Escudo',
  description: 'Organize o seu salário, controle envelopes, acumule micro-poupança e ative a pausa anti-impulso de 24h.',
};

export default function OrcamentoPage() {
  return (
    <div className={`orc-root ${jakarta.variable}`}>
      <OrcamentoApp />
    </div>
  );
}
