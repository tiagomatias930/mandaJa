'use strict';

(function () {
  const LANG_KEY = 'mandaja_lang';

  const dict = {
    pt: {
      // Auth
      'auth.kicker': 'A sua carteira, sempre consigo',
      'auth.showcaseTitle': 'Pequenos passos.<br>Grandes planos.',
      'auth.showcaseCopy': 'Guarde um pouco todos os meses e veja os seus objetivos ganharem forma.',
      'auth.visualBalanceLabel': 'Saldo da carteira',
      'auth.visualGoalsTitle': 'Os seus objetivos',
      'auth.visualGoalsSub': 'Um passo de cada vez',
      'auth.visualFloatTitle': 'Depósito confirmado',
      'auth.visualFloatSub': 'A sua poupança cresce',
      'auth.eyebrow': 'BEM-VINDO AO MANDAJÁ',
      'auth.loginTitle': 'Bem-vindo de volta',
      'auth.loginDesc': 'Entre na sua conta para continuar a construir os seus planos.',
      'auth.registerTitle': 'Criar conta',
      'auth.registerDesc': 'Comece hoje a construir a sua poupança em kwanzas.',
      'auth.tabLogin': 'Entrar',
      'auth.tabRegister': 'Criar conta',
      'auth.labelName': 'Nome completo',
      'auth.phName': 'O seu nome completo',
      'auth.labelEmail': 'Email',
      'auth.phEmail': 'nome@exemplo.com',
      'auth.labelPhone': 'Número de telemóvel',
      'auth.labelIban': 'IBAN para levantamentos',
      'auth.ibanHint': 'Usaremos este IBAN para enviar os seus levantamentos por transferência bancária via MandaJá.',
      'auth.labelPassword': 'Palavra-passe',
      'auth.phPassword': 'A sua palavra-passe',
      'auth.phNewPassword': 'Pelo menos 6 caracteres',
      'auth.labelConfirmPassword': 'Confirmar palavra-passe',
      'auth.phConfirmPassword': 'Repita a palavra-passe',
      'auth.acceptTerms': 'Li e aceito a <a href="/legal" target="_blank" rel="noopener">Política de privacidade e os Termos de utilização</a>.',
      'auth.btnLogin': 'Entrar na minha conta',
      'auth.btnRegister': 'Criar a minha conta',
      'auth.verifyPrompt': 'Enviámos um código de 6 dígitos para <strong id="verification-email-label"></strong>. O código expira em 15 minutos.',
      'auth.labelCode': 'Código de confirmação',
      'auth.btnVerify': 'Confirmar e-mail',
      'auth.btnResend': 'Reenviar código',
      'auth.hint': 'Os seus dados são protegidos e usados apenas para gerir a sua conta.',
      'auth.noAccount': 'Ainda não tem conta?',
      'auth.hasAccount': 'Já tem conta?',
      'auth.switchToRegister': 'Criar conta',
      'auth.switchToLogin': 'Entrar',
      'auth.foot': 'Os seus dados e a sua poupança estão protegidos',

      // App topbar / offline / notifications
      'top.hello': 'Olá',
      'top.refresh': 'Actualizar',
      'top.notifications': 'Notificações',
      'offline.title': 'Modo offline',
      'offline.desc': 'A mostrar os últimos dados sincronizados. Ações financeiras ficam indisponíveis até voltar a ligar-se.',
      'np.title': 'Notificações',
      'np.readAll': 'Marcar todas como lidas',

      // Home
      'home.walletName': 'MandaJa Wallet',
      'home.balanceLabel': 'Saldo disponível',
      'home.actionDeposit': 'Depositar',
      'home.actionStatement': 'Extrato',
      'home.actionProfile': 'Perfil',
      'home.actionGoals': 'Metas',
      'home.actionWithdraw': 'Levantar',
      'home.nextWithdrawal': 'Próximo levantamento',
      'home.tbd': 'A definir',
      'home.waitingAdmin': 'Aguardando definição do administrador',
      'home.depositDay': 'Dia mensal do depósito',
      'home.depositDayHint': 'Definido nas definições da sua conta',
      'home.recent': 'Actividade recente',
      'home.seeAll': 'Ver tudo',

      // Goals
      'goals.title': 'Metas de longo prazo',
      'goals.sub': 'Planeie o valor e o ritmo da sua poupança.',
      'goals.name': 'Nome da meta',
      'goals.namePh': 'Ex.: Fundo de emergência',
      'goals.target': 'Valor necessário (AOA)',
      'goals.contribution': 'Valor por depósito (AOA)',
      'goals.period': 'Periodicidade',
      'goals.monthly': 'Mensal',
      'goals.weekly': 'Semanal',
      'goals.daily': 'Diária',
      'goals.createBtn': 'Criar meta',
      'goals.note': 'Os depósitos são feitos por si; a periodicidade é um plano, não uma cobrança automática.',

      // Withdrawals
      'wd.title': 'Levantamentos',
      'wd.sub': 'Receba o seu saldo por transferência bancária através da MandaJá.',
      'wd.amount': 'Valor a levantar (AOA)',
      'wd.iban': 'IBAN angolano (opcional para substituir o guardado)',
      'wd.hint': 'O seu IBAN e número de telefone serão enviados ao administrador para pagamento manual. Tempo estimado: 10 minutos, com envio de comprovativo.',
      'wd.submit': 'Pedir levantamento',

      // Deposit
      'dep.title': 'Novo depósito',
      'dep.sub': 'Adicione o valor mensal da sua poupança.',
      'dep.amount': 'Valor a depositar',
      'dep.method': 'Método de pagamento',
      'dep.goal': 'Associar a uma meta (opcional)',
      'dep.generalSavings': 'Poupança geral',
      'dep.phone': 'Telemóvel associado',
      'dep.dailyLimit': 'Limite diário',
      'dep.submit': 'Ver dados de pagamento',
      'dep.note': 'O pagamento é feito por Entidade e Referência (limite diário de 25.000 AOA). Após pagar, envie o comprovativo para confirmação.',

      // Statement
      'st.title': 'Extrato',
      'st.sub': 'Histórico de depósitos e levantamentos.',
      'st.totalSaved': 'Total poupado',
      'st.confirmed': 'Confirmados',

      // Profile
      'pf.role': 'Poupança mensal',
      'pf.balance': 'Saldo',
      'pf.deposits': 'Depósitos',
      'pf.withdrawal': 'Levantamento',
      'pf.myAccount': 'A minha conta',
      'pf.nameContacts': 'Nome e contactos',
      'pf.phone': 'Telemóvel',
      'pf.memberSince': 'Membro desde',
      'pf.mySavings': 'A minha poupança',
      'pf.withdrawalDate': 'Data de levantamento',
      'pf.method': 'Método',
      'pf.totalSaved': 'Total poupado',
      'pf.preferences': 'Preferências',
      'pf.theme': 'Tema da aplicação',
      'pf.themeDesc': 'Escolha entre aparência clara e escura',
      'pf.themeLight': 'Claro',
      'pf.themeDark': 'Escuro',
      'pf.language': 'Idioma',
      'pf.languageDesc': 'Escolha entre Português e Inglês',
      'pf.inapp': 'Notificações na app',
      'pf.inappDesc': 'Avisos de depósitos e lembretes',
      'pf.email': 'E-mails de lembrete',
      'pf.emailDesc': 'Aviso mensal para fazer o depósito',
      'pf.sounds': 'Sons de notificação',
      'pf.soundsDesc': 'Som diferente para depósitos, levantamentos e outros avisos',
      'pf.autoSave': 'As alterações são guardadas automaticamente.',
      'pf.schedule': 'Calendário',
      'pf.scheduleIntro': 'Defina uma vez o seu dia de depósito e a data em que pretende levantar. Para alterar depois, envie um pedido à equipa.',
      'pf.depositDayLabel': 'Dia mensal do depósito',
      'pf.withdrawalDateLabel': 'Data pretendida para levantamento',
      'pf.saveSchedule': 'Guardar calendário',
      'pf.security': 'Segurança',
      'pf.changePassword': 'Alterar palavra-passe',
      'pf.changePasswordDesc': 'Actualize a sua palavra-passe de acesso',
      'pf.enablePush': 'Activar notificações push',
      'pf.pushNote': 'Receba avisos mesmo com a aplicação fechada. É necessária a configuração VAPID no servidor.',
      'pf.legal': 'Política de privacidade e termos de utilização',
      'pf.adminLink': 'Abrir painel administrativo',
      'pf.logout': 'Terminar sessão',

      // Bottom nav
      'nav.home': 'Início',
      'nav.deposit': 'Depositar',
      'nav.statement': 'Extrato',
      'nav.goals': 'Metas',
      'nav.profile': 'Perfil',

      // Common / Modal
      'modal.close': 'Fechar',
      'toast.openingPayment': 'Código QR pronto. Digitalize para concluir o pagamento.',
      'toast.depositSuccess': 'Pagamento confirmado! O saldo está a ser actualizado.',
      'toast.depositFailure': 'O pagamento não foi concluído.',
      'wd.statusPending': 'Em processamento (10 min)',
      'wd.statusSubmitting': 'A confirmar com a MandaJá',
      'wd.statusProcessing': 'A aguardar o banco',
      'wd.statusPaid': 'Pago',
      'wd.statusApproved': 'Aprovado',
      'wd.statusRejected': 'Recusado',
      'wd.statusFailed': 'Em verificação pela MandaJá',

      // Goals delete & Support
      'goals.delete': 'Eliminar',
      'goals.deleteConfirm': 'Tem a certeza de que pretende eliminar esta meta? O saldo já depositado mantém-se na sua carteira.',
      'goals.deleted': 'Meta eliminada com sucesso.',
      'goals.empty': 'Ainda não criou metas.',
      'pf.support': 'Contactar assistência',
      'pf.supportDesc': 'Reporte erros, correcções ou eliminação de conta',
      'sup.title': 'Contactar assistência',
      'sup.sub': 'Reporte erros, correcções, pagamentos a mais ou pedidos como eliminar a conta.',
      'sup.category': 'Tipo de pedido',
      'sup.catBug': 'Erro ou dificuldade técnica',
      'sup.catOverpayment': 'Enviei dinheiro a mais',
      'sup.catCorrection': 'Correcção de dados ou saldo',
      'sup.catDeleteGoal': 'Eliminar uma meta',
      'sup.catDeleteAccount': 'Eliminar a minha conta',
      'sup.catOther': 'Outro assunto',
      'sup.subject': 'Assunto',
      'sup.subjectPh': 'Ex.: Corrigir valor ou eliminar conta',
      'sup.message': 'Descrição',
      'sup.messagePh': 'Explique o que aconteceu com o máximo de detalhes...',
      'sup.submit': 'Enviar pedido',
      'sup.note': 'A nossa equipa analisa todos os pedidos e envia uma resposta na aplicação.',
      'sup.myRequests': 'Os meus pedidos',
      'sup.empty': 'Ainda não enviou pedidos de assistência.',
      'sup.sent': 'Pedido enviado! A nossa equipa irá responder em breve.',
      'sup.replyLabel': 'Resposta da equipa:',
      'sup.statusOpen': 'Em aberto',
      'sup.statusInProgress': 'Em análise',
      'sup.statusResolved': 'Resolvido',
      'sup.statusClosed': 'Fechado',

      // Navigation guide
      'guide.open': 'Guia de navegação',
      'guide.close': 'Fechar guia',
      'guide.skip': 'Saltar guia',
      'guide.prev': 'Anterior',
      'guide.next': 'Próximo',
      'guide.done': 'Concluir',
      'guide.profileTitle': 'Guia de navegação',
      'guide.profileDesc': 'Rever como funciona cada área e botão da aplicação',
      'guide.toastDone': 'Guia concluído! Pode revê-lo quando quiser no ícone "?" ou em Perfil.',
      'guide.s1.badge': 'Bem-vindo',
      'guide.s1.title': 'Conheça o MandaJá',
      'guide.s1.text': 'Vamos fazer uma visita rápida pela aplicação para lhe mostrar onde fica cada funcionalidade e o que cada botão faz. Demora menos de 1 minuto!',
      'guide.s2.badge': 'Início',
      'guide.s2.title': 'Cartão de saldo',
      'guide.s2.text': 'Aqui vê o saldo disponível na sua carteira em kwanzas (AOA), o total de depósitos confirmados e a data actual.',
      'guide.s3.badge': 'Início',
      'guide.s3.title': 'Ações rápidas',
      'guide.s3.text': 'Estes atalhos levam-no directamente às principais funções: Depositar, Extrato, Perfil, Metas, Levantar e Meu Orçamento.',
      'guide.s4.badge': 'Início',
      'guide.s4.title': 'Botão Depositar',
      'guide.s4.text': 'Toque aqui sempre que quiser adicionar dinheiro à sua poupança através de código QR.',
      'guide.s5.badge': 'Início',
      'guide.s5.title': 'Botão Meu Orçamento',
      'guide.s5.text': 'Abre o painel de orçamento mensal para organizar receitas, despesas por categoria e calcular quanto pode poupar.',
      'guide.s6.badge': 'Início',
      'guide.s6.title': 'Datas da sua poupança',
      'guide.s6.text': 'Estes cartões mostram a data do seu próximo levantamento e o dia mensal que escolheu para fazer o depósito.',
      'guide.s7.badge': 'Barra superior',
      'guide.s7.title': 'Ajuda, Actualizar e Notificações',
      'guide.s7.text': 'O ícone "?" reabre este guia a qualquer momento. As setas actualizam o seu saldo e o sino mostra alertas de depósitos, levantamentos e respostas da equipa.',
      'guide.s8.badge': 'Navegação',
      'guide.s8.title': 'Barra inferior',
      'guide.s8.text': 'Use esta barra fixa para alternar rapidamente entre Início, Depositar, Extrato, Metas e Perfil em qualquer ecrã.',
      'guide.s9.badge': 'Depositar',
      'guide.s9.title': 'Como fazer um depósito',
      'guide.s9.text': 'Escolha ou escreva o valor (até 25.000 AOA por dia), associe a uma meta se quiser e toque em "Gerar código QR" para efectuar o pagamento.',
      'guide.s10.badge': 'Extrato',
      'guide.s10.title': 'Extrato e histórico',
      'guide.s10.text': 'Consulte o total poupado, quantos depósitos já foram confirmados e acompanhe o estado de todos os depósitos e levantamentos.',
      'guide.s11.badge': 'Metas',
      'guide.s11.title': 'Metas de poupança',
      'guide.s11.text': 'Crie objectivos (como Fundo de emergência), defina o valor alvo e a periodicidade para acompanhar o progresso de cada plano.',
      'guide.s12.badge': 'Levantar',
      'guide.s12.title': 'Levantamentos para o seu IBAN',
      'guide.s12.text': 'Quando a data de levantamento estiver disponível, indique o valor (a taxa de serviço de 1% aparece calculada) e envie o pedido para transferência.',
      'guide.s13.badge': 'Perfil',
      'guide.s13.title': 'Perfil, calendário e definições',
      'guide.s13.text': 'Edite os seus dados, defina o dia de depósito e levantamento, altere idioma/tema/sons, contacte a assistência ou reveja este guia quando quiser.',
    },
    en: {
      // Auth
      'auth.kicker': 'Your wallet, always with you',
      'auth.showcaseTitle': 'Small steps.<br>Big plans.',
      'auth.showcaseCopy': 'Save a little every month and watch your goals take shape.',
      'auth.visualBalanceLabel': 'Wallet balance',
      'auth.visualGoalsTitle': 'Your goals',
      'auth.visualGoalsSub': 'One step at a time',
      'auth.visualFloatTitle': 'Deposit confirmed',
      'auth.visualFloatSub': 'Your savings grow',
      'auth.eyebrow': 'WELCOME TO MANDAJÁ',
      'auth.loginTitle': 'Welcome back',
      'auth.loginDesc': 'Sign in to your account to keep building your plans.',
      'auth.registerTitle': 'Create account',
      'auth.registerDesc': 'Start building your savings in kwanza today.',
      'auth.tabLogin': 'Sign in',
      'auth.tabRegister': 'Create account',
      'auth.labelName': 'Full name',
      'auth.phName': 'Your full name',
      'auth.labelEmail': 'Email',
      'auth.phEmail': 'name@example.com',
      'auth.labelPhone': 'Mobile number',
      'auth.labelIban': 'IBAN for withdrawals',
      'auth.ibanHint': 'We will use this IBAN to send your withdrawals by bank transfer via MandaJá.',
      'auth.labelPassword': 'Password',
      'auth.phPassword': 'Your password',
      'auth.phNewPassword': 'At least 6 characters',
      'auth.labelConfirmPassword': 'Confirm password',
      'auth.phConfirmPassword': 'Repeat password',
      'auth.acceptTerms': 'I have read and accept the <a href="/legal" target="_blank" rel="noopener">Privacy Policy and Terms of Use</a>.',
      'auth.btnLogin': 'Sign in to my account',
      'auth.btnRegister': 'Create my account',
      'auth.verifyPrompt': 'We sent a 6-digit code to <strong id="verification-email-label"></strong>. The code expires in 15 minutes.',
      'auth.labelCode': 'Confirmation code',
      'auth.btnVerify': 'Confirm email',
      'auth.btnResend': 'Resend code',
      'auth.hint': 'Your data is protected and used only to manage your account.',
      'auth.noAccount': "Don't have an account yet?",
      'auth.hasAccount': 'Already have an account?',
      'auth.switchToRegister': 'Create account',
      'auth.switchToLogin': 'Sign in',
      'auth.foot': 'Your data and savings are protected',

      // App topbar / offline / notifications
      'top.hello': 'Hello',
      'top.refresh': 'Refresh',
      'top.notifications': 'Notifications',
      'offline.title': 'Offline mode',
      'offline.desc': 'Showing the latest synced data. Financial actions are unavailable until you reconnect.',
      'np.title': 'Notifications',
      'np.readAll': 'Mark all as read',

      // Home
      'home.walletName': 'MandaJa Wallet',
      'home.balanceLabel': 'Available balance',
      'home.actionDeposit': 'Deposit',
      'home.actionStatement': 'Statement',
      'home.actionProfile': 'Profile',
      'home.actionGoals': 'Goals',
      'home.actionWithdraw': 'Withdraw',
      'home.nextWithdrawal': 'Next withdrawal',
      'home.tbd': 'To be defined',
      'home.waitingAdmin': 'Waiting for administrator schedule',
      'home.depositDay': 'Monthly deposit day',
      'home.depositDayHint': 'Set in your account settings',
      'home.recent': 'Recent activity',
      'home.seeAll': 'See all',

      // Goals
      'goals.title': 'Long-term goals',
      'goals.sub': 'Plan the amount and pace of your savings.',
      'goals.name': 'Goal name',
      'goals.namePh': 'E.g.: Emergency fund',
      'goals.target': 'Target amount (AOA)',
      'goals.contribution': 'Amount per deposit (AOA)',
      'goals.period': 'Frequency',
      'goals.monthly': 'Monthly',
      'goals.weekly': 'Weekly',
      'goals.daily': 'Daily',
      'goals.createBtn': 'Create goal',
      'goals.note': 'Deposits are made by you; frequency is a plan, not an automatic charge.',

      // Withdrawals
      'wd.title': 'Withdrawals',
      'wd.sub': 'Receive your balance by bank transfer through MandaJá.',
      'wd.amount': 'Amount to withdraw (AOA)',
      'wd.iban': 'Angolan IBAN (optional to replace saved one)',
      'wd.hint': 'Your IBAN and phone number will be sent to the administrator for manual payout. Estimated time: 10 minutes, with proof of payment.',
      'wd.submit': 'Request withdrawal',

      // Deposit
      'dep.title': 'New deposit',
      'dep.sub': 'Add your monthly savings amount.',
      'dep.amount': 'Amount to deposit',
      'dep.method': 'Payment method',
      'dep.goal': 'Link to a goal (optional)',
      'dep.generalSavings': 'General savings',
      'dep.phone': 'Linked phone number',
      'dep.dailyLimit': 'Daily limit',
      'dep.submit': 'View payment details',
      'dep.note': 'Payment is made by Entity and Reference (daily limit of 25,000 AOA). After paying, upload the receipt for confirmation.',

      // Statement
      'st.title': 'Statement',
      'st.sub': 'History of deposits and withdrawals.',
      'st.totalSaved': 'Total saved',
      'st.confirmed': 'Confirmed',

      // Profile
      'pf.role': 'Monthly savings',
      'pf.balance': 'Balance',
      'pf.deposits': 'Deposits',
      'pf.withdrawal': 'Withdrawal',
      'pf.myAccount': 'My account',
      'pf.nameContacts': 'Name and contacts',
      'pf.phone': 'Mobile phone',
      'pf.memberSince': 'Member since',
      'pf.mySavings': 'My savings',
      'pf.withdrawalDate': 'Withdrawal date',
      'pf.method': 'Method',
      'pf.totalSaved': 'Total saved',
      'pf.preferences': 'Preferences',
      'pf.theme': 'App theme',
      'pf.themeDesc': 'Choose between light and dark appearance',
      'pf.themeLight': 'Light',
      'pf.themeDark': 'Dark',
      'pf.language': 'Language',
      'pf.languageDesc': 'Choose between Portuguese and English',
      'pf.inapp': 'In-app notifications',
      'pf.inappDesc': 'Deposit alerts and reminders',
      'pf.email': 'Reminder emails',
      'pf.emailDesc': 'Monthly reminder to make your deposit',
      'pf.sounds': 'Notification sounds',
      'pf.soundsDesc': 'Different sound for deposits, withdrawals and alerts',
      'pf.autoSave': 'Changes are saved automatically.',
      'pf.schedule': 'Schedule',
      'pf.scheduleIntro': 'Set your deposit day and preferred withdrawal date once. To change it later, send a request to the team.',
      'pf.depositDayLabel': 'Monthly deposit day',
      'pf.withdrawalDateLabel': 'Preferred withdrawal date',
      'pf.saveSchedule': 'Save schedule',
      'pf.security': 'Security',
      'pf.changePassword': 'Change password',
      'pf.changePasswordDesc': 'Update your access password',
      'pf.enablePush': 'Enable push notifications',
      'pf.pushNote': 'Receive alerts even when the app is closed. Server VAPID configuration is required.',
      'pf.legal': 'Privacy Policy and Terms of Use',
      'pf.adminLink': 'Open admin panel',
      'pf.logout': 'Sign out',

      // Bottom nav
      'nav.home': 'Home',
      'nav.deposit': 'Deposit',
      'nav.statement': 'Statement',
      'nav.goals': 'Goals',
      'nav.profile': 'Profile',

      // Common / Modal
      'modal.close': 'Close',
      'toast.openingPayment': 'QR code ready. Scan to complete payment.',
      'toast.depositSuccess': 'Payment confirmed! Your balance is being updated.',
      'toast.depositFailure': 'Payment was not completed.',
      'wd.statusPending': 'Processing (10 min)',
      'wd.statusSubmitting': 'Confirming with MandaJá',
      'wd.statusProcessing': 'Waiting for bank',
      'wd.statusPaid': 'Paid',
      'wd.statusApproved': 'Approved',
      'wd.statusRejected': 'Rejected',
      'wd.statusFailed': 'Being verified by MandaJá',

      // Goals delete & Support
      'goals.delete': 'Delete',
      'goals.deleteConfirm': 'Are you sure you want to delete this goal? Any deposited balance remains safe in your wallet.',
      'goals.deleted': 'Goal deleted successfully.',
      'goals.empty': 'You have not created any goals yet.',
      'pf.support': 'Contact support',
      'pf.supportDesc': 'Report bugs, corrections, or account deletion requests',
      'sup.title': 'Contact support',
      'sup.sub': 'Report errors, corrections, overpayments, or requests like deleting your account.',
      'sup.category': 'Request type',
      'sup.catBug': 'Technical issue or bug',
      'sup.catOverpayment': 'I sent too much money',
      'sup.catCorrection': 'Data or balance correction',
      'sup.catDeleteGoal': 'Delete a goal',
      'sup.catDeleteAccount': 'Delete my account',
      'sup.catOther': 'Other',
      'sup.subject': 'Subject',
      'sup.subjectPh': 'E.g.: Fix amount or delete account',
      'sup.message': 'Description',
      'sup.messagePh': 'Explain what happened with as much detail as possible...',
      'sup.submit': 'Send request',
      'sup.note': 'Our team reviews every request and replies inside the app.',
      'sup.myRequests': 'My requests',
      'sup.empty': 'You have not sent any support requests yet.',
      'sup.sent': 'Request sent! Our team will reply shortly.',
      'sup.replyLabel': 'Team reply:',
      'sup.statusOpen': 'Open',
      'sup.statusInProgress': 'In review',
      'sup.statusResolved': 'Resolved',
      'sup.statusClosed': 'Closed',

      // Navigation guide
      'guide.open': 'Navigation guide',
      'guide.close': 'Close guide',
      'guide.skip': 'Skip guide',
      'guide.prev': 'Back',
      'guide.next': 'Next',
      'guide.done': 'Finish',
      'guide.profileTitle': 'Navigation guide',
      'guide.profileDesc': 'Review how each area and button in the app works',
      'guide.toastDone': 'Guide finished! You can replay it anytime from the "?" icon or in Profile.',
      'guide.s1.badge': 'Welcome',
      'guide.s1.title': 'Meet MandaJá',
      'guide.s1.text': 'Let’s take a quick tour so you know where every feature lives and what each button does. It takes less than a minute!',
      'guide.s2.badge': 'Home',
      'guide.s2.title': 'Balance card',
      'guide.s2.text': 'Here you see your available wallet balance in kwanza (AOA), total confirmed deposits, and today’s date.',
      'guide.s3.badge': 'Home',
      'guide.s3.title': 'Quick actions',
      'guide.s3.text': 'These shortcuts take you straight to the main features: Deposit, Statement, Profile, Goals, Withdraw, and My Budget.',
      'guide.s4.badge': 'Home',
      'guide.s4.title': 'Deposit button',
      'guide.s4.text': 'Tap here whenever you want to add money to your savings using a QR code.',
      'guide.s5.badge': 'Home',
      'guide.s5.title': 'My Budget button',
      'guide.s5.text': 'Opens the monthly budget planner to organize income, expenses by category, and calculate how much you can save.',
      'guide.s6.badge': 'Home',
      'guide.s6.title': 'Your savings dates',
      'guide.s6.text': 'These cards show your next withdrawal date and the monthly day you chose for making deposits.',
      'guide.s7.badge': 'Top bar',
      'guide.s7.title': 'Help, Refresh & Notifications',
      'guide.s7.text': 'The "?" icon reopens this guide anytime. The refresh button syncs your balance, and the bell shows deposit, withdrawal, and support alerts.',
      'guide.s8.badge': 'Navigation',
      'guide.s8.title': 'Bottom navigation bar',
      'guide.s8.text': 'Use this fixed bar to quickly switch between Home, Deposit, Statement, Goals, and Profile from any screen.',
      'guide.s9.badge': 'Deposit',
      'guide.s9.title': 'How to make a deposit',
      'guide.s9.text': 'Choose or enter an amount (up to 25,000 AOA/day), optionally link a goal, and tap "Generate QR code" to complete payment.',
      'guide.s10.badge': 'Statement',
      'guide.s10.title': 'Statement & history',
      'guide.s10.text': 'Check your total saved, how many deposits are confirmed, and track the status of every deposit and withdrawal.',
      'guide.s11.badge': 'Goals',
      'guide.s11.title': 'Savings goals',
      'guide.s11.text': 'Create targets (like an emergency fund), set your goal amount and frequency, and track progress for each plan.',
      'guide.s12.badge': 'Withdraw',
      'guide.s12.title': 'Withdrawals to your IBAN',
      'guide.s12.text': 'Once your withdrawal date opens, enter the amount (the 1% service fee is calculated automatically) and submit your transfer request.',
      'guide.s13.badge': 'Profile',
      'guide.s13.title': 'Profile, schedule & settings',
      'guide.s13.text': 'Edit your details, set your deposit/withdrawal schedule, switch language/theme/sounds, contact support, or replay this guide anytime.',
    },
  };

  function getLang() {
    try {
      return localStorage.getItem(LANG_KEY) === 'en' ? 'en' : 'pt';
    } catch {
      return 'pt';
    }
  }

  function t(key, fallback) {
    const lang = getLang();
    return dict[lang]?.[key] ?? dict.pt[key] ?? fallback ?? key;
  }

  function apply(lang) {
    const current = lang === 'en' ? 'en' : 'pt';
    const table = dict[current];
    document.documentElement.lang = current === 'en' ? 'en' : 'pt-AO';

    document.querySelectorAll('[data-i18n]').forEach((el) => {
      const val = table[el.dataset.i18n];
      if (val !== undefined) el.textContent = val;
    });
    document.querySelectorAll('[data-i18n-html]').forEach((el) => {
      const val = table[el.dataset.i18nHtml];
      if (val !== undefined) el.innerHTML = val;
    });
    document.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
      const val = table[el.dataset.i18nPlaceholder];
      if (val !== undefined) el.setAttribute('placeholder', val);
    });
    document.querySelectorAll('[data-i18n-title]').forEach((el) => {
      const val = table[el.dataset.i18nTitle];
      if (val !== undefined) el.setAttribute('title', val);
    });
    document.querySelectorAll('[data-i18n-aria-label]').forEach((el) => {
      const val = table[el.dataset.i18nAriaLabel];
      if (val !== undefined) el.setAttribute('aria-label', val);
    });

    const langSelect = document.querySelector('#lang-select');
    if (langSelect) langSelect.value = current;

    document.querySelectorAll('[data-lang-btn]').forEach((btn) => {
      const active = btn.dataset.langBtn === current;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
  }

  function setLang(lang) {
    const next = lang === 'en' ? 'en' : 'pt';
    try {
      localStorage.setItem(LANG_KEY, next);
    } catch {}
    apply(next);
    window.dispatchEvent(new CustomEvent('mandaja:langchange', { detail: { lang: next } }));
  }

  window.MandaJaI18n = { getLang, setLang, t, apply };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => apply(getLang()));
  } else {
    apply(getLang());
  }
})();
