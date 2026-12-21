export const metadata = { title: 'Política e Termos — MandaJa' };

export default function LegalPage() {
  return <main className="legal">
    <a href="/">← Voltar à MandaJa</a>
    <img src="/logo.png" alt="MandaJa" width="72" height="72" />
    <h1>Política de privacidade e termos de utilização</h1>
    <p className="updated">Última actualização: 16 de Dezembro de 2026</p>
    <h2>Utilização da carteira</h2>
    <p>A MandaJá permite acompanhar depósitos de poupança em kwanzas e submeter pedidos de levantamento. Os pagamentos são processados de forma segura através da MandaJá; um depósito só entra no saldo depois da confirmação do pagamento.</p>
    <h2>Pedidos de levantamento</h2>
    <p>Os pedidos ficam pendentes até à análise administrativa. A decisão e a respectiva justificação são comunicadas na aplicação. Um pedido aprovado reduz o saldo disponível.</p>
    <h2>Metas de poupança</h2>
    <p>As metas ajudam a planear valores e periodicidade de depósitos. A criação de uma meta não agenda automaticamente cobranças nem garante rendimentos.</p>
    <h2>Dados e notificações</h2>
    <p>Usamos os dados da conta para operar a carteira, proteger o acesso e enviar avisos por e-mail ou notificações push quando autorizados. Pode gerir as preferências de comunicação no seu perfil.</p>
    <h2>Segurança e contacto</h2>
    <p>Mantenha as credenciais privadas e contacte a equipa MandaJa através dos canais oficiais para pedidos de acesso, correcção ou remoção de dados.</p>
    <p className="notice">Este texto é uma versão inicial do produto e deve ser revisto e completado com os dados legais e contactos oficiais da entidade antes da publicação comercial.</p>
  </main>;
}
