import { Plus_Jakarta_Sans } from 'next/font/google';
import '../orcamento/orcamento.css';
import './admin.css';
import AdminApp from './AdminApp';

const jakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700', '800'],
  variable: '--font-jakarta',
});

export const metadata = {
  title: 'MandaJá — Painel Administrativo',
  description: 'Gestão de utilizadores, depósitos, levantamentos, tickets e definições da carteira MandaJá.',
};

export default function AdminPage() {
  return (
    <div className={`orc-root ${jakarta.variable}`}>
      <AdminApp />
    </div>
  );
}
