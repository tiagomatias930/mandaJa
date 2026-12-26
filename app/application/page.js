import { Plus_Jakarta_Sans } from 'next/font/google';
import '../orcamento/orcamento.css';
import WalletApp from './WalletApp';

const jakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700', '800'],
  variable: '--font-jakarta',
});

export const metadata = {
  title: 'MandaJá — Carteira Digital',
  description: 'A sua carteira digital de poupança mensal em kwanza.',
};

export default function ApplicationPage() {
  return (
    <div className={`orc-root ${jakarta.variable}`}>
      <WalletApp />
    </div>
  );
}
