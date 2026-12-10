# Como o sistema funciona

Há uma versão visual deste documento na tela pública **Como funciona** (`/como-funciona`, link no rodapé): um fluxograma interativo por pessoa, com modo de apresentação. O conteúdo dela fica em `src/config/comoFunciona.js`; ao mudar uma regra aqui, atualize também o passo correspondente lá.

## Papéis

O login é só com Google. Contas `@ifc.edu.br` podem acumular papéis, definidos em **Administração → Usuários e papéis**:

| Papel | O que permite |
|---|---|
| Administrador | Gerencia usuários, papéis e backups e vê todos os estágios. |
| Servidor (setor de estágios) | Acompanha todos os estágios, aprova e inclui novos. |
| Orientador | Orienta estudantes e avalia bancas. |
| Supervisor | Supervisiona estudantes e valida atividades. |

- No primeiro acesso, toda conta `@ifc.edu.br` entra como orientador e supervisor. O administrador ajusta depois.
- Um papel não pode ser retirado enquanto a pessoa tiver estudantes ou bancas em aberto nele. Ninguém altera os próprios papéis.
- O **supervisor externo** é cadastrado pelo setor de estágios ou pelo administrador, e só entra depois disso. Ele vê só os seus supervisionados, valida atividades e preenche a FAC.
- Desativar uma conta preserva os dados e bloqueia o acesso.

As regras ficam em `src/config/papeis.js`.

## Acesso do estudante

| Situação | O que vê |
|---|---|
| Entrou por "Entrar" com um e-mail sem cadastro | Volta à tela inicial, com a orientação. Quem já salvou um rascunho segue para o formulário. |
| Entrou por "Iniciar meu estágio" com um e-mail sem cadastro | Só o formulário do estágio. A conta ainda não existe. |
| Enviou o formulário | "Seu cadastro está em análise", o próprio cadastro e o perfil. |
| Estágio aprovado | Painel, atividades e fichas. |
| Desligado de um estágio aprovado | Painel e histórico, e pode cadastrar o novo estágio. |

A concedente é escolhida de uma lista. Se faltar, o estudante salva o rascunho e pede o cadastro ao setor.

O supervisor também vem da lista. Se ainda não tiver cadastro, o estudante marca **Meu supervisor não está na lista** e informa nome, e-mail, função e CPF. A conta é criada na aprovação do estágio:

- aprovado pelo orientador, o supervisor fica pendente, e o setor recebe um aviso para aprovar a conta em **Usuários > Pendentes**;
- aprovado pelo setor ou pelo administrador, a conta já entra aprovada.

Quando a conta é aprovada, o supervisor recebe um e-mail com o acesso (ligável em **E-mails automáticos**). E-mail `@ifc.edu.br` não vale: o servidor do IFC entra uma vez com a própria conta e é escolhido na lista.

Aprovam o estágio o orientador escolhido, o setor de estágios e o administrador. O setor também pode incluir o estágio direto, em **Inclusão de estágios**.

## Atividades

- O estudante registra atividades em qualquer dia, exceto domingo, até 6 horas por dia. A escala de horários é só uma referência.
- O supervisor valida ou invalida cada atividade. Só as validadas contam.
- Ao completar a carga horária, o estágio passa para a etapa final: fichas, relatório e banca.

## Fichas e relatório

| Documento | Quem preenche |
|---|---|
| FAA (autoavaliação) | Estudante |
| FAC (avaliação da concedente) | Supervisor, depois de cumpridas as horas |
| FAPO (avaliação do orientador) | Orientador |
| FARE (ata da banca) | Orientador |

**FAC:** só o supervisor vinculado altera, até a ata ser emitida. A média vai para a ata; sem FAC no sistema, o orientador digita a nota da ficha em papel.

**Relatório:** o estudante envia o PDF no modelo do curso (até 10 MB). No Técnico em Informática, pode escrever no próprio sistema. O orientador aprova ou devolve com parecer. Os cursos que escrevem no sistema ficam em `src/config/relatorio.js`.

Os modelos das fichas em PDF ficam nesta pasta (`docs/`) e são usados pelo sistema: não renomeie nem apague.

## Banca

- Só o orientador do estudante marca, remarca ou cancela, e só depois de aprovar o relatório.
- O prazo é de 60 dias depois de cumpridas as horas. Com 30 dias sem banca marcada, estudante e orientador recebem um aviso.
- Os participantes recebem um convite de agenda por e-mail, com o relatório anexado. O supervisor pode ser convidado, sem ser avaliador.

## Encerramento

1. O orientador preenche a ata. A nota final é a soma de nota × peso, dividida por 10.
2. Ao concluir o estágio, atividades e fichas ficam só para consulta. O orientador ou o administrador pode reabrir.
3. O orientador cadastra a ata no SIPAC, fora do sistema: **Protocolo > Menu > Documentos > Cadastrar Documento**, com tipo ATA, o PDF da ata anexado, os membros da banca e ele mesmo como assinantes, o estudante como interessado e a movimentação inicial para a coordenação de extensão, estágios e egressos. A página do estudante tem o passo a passo numa janela, com cada valor pronto para copiar. O tipo de documento, a unidade e as orientações extras ficam em **Administração > Ata no SIPAC**.
4. O orientador informa no sistema o número do documento. O setor de estágios recebe um aviso.
5. O setor confere a ata no SIPAC e registra o recebimento, e o processo termina.

## Desligamento

- Pode ser registrado antes da banca, sem exigir fichas. Uma banca marcada é cancelada. O estudante e os participantes devem ser avisados por outro meio.
- O histórico fica guardado, e o estudante pode começar outro estágio.
- Para aproveitar as horas validadas, o estudante faz o pedido em **Fichas** e entrega a ficha de acompanhamento assinada. As horas só contam depois que o orientador ou a gestão confirma o recebimento.
- O desligamento pode ser revertido enquanto o estudante não iniciar outro estágio.

## E-mails e notificações

- **Administração → E-mails automáticos** liga e desliga cada tipo de e-mail.
- **Administração → Relatório semanal por e-mail** define dia e horário do resumo enviado aos supervisores. Começa desligado.
- Cada pessoa escolhe o que recebe em **Meu perfil → E-mails da plataforma**.
- O sino mostra os avisos dentro do sistema e guarda o histórico por 90 dias. Os textos ficam em `src/config/notificacoes.js`.
- Os e-mails agendados saem do serviço `relatorio-semanal`, que verifica a programação a cada 15 minutos. Veja [Lembretes de atividades](lembretes.md).

## Privacidade (LGPD)

A página `/privacidade` explica quais dados são tratados e por quê. Ao mudar o tratamento de dados, atualize o texto e a data em `src/views/privacidade.ejs`.

O sistema usa só o cookie de sessão, por isso não pede consentimento. Cookies de análise ou de terceiros exigiriam pedir.

Coluna nova com texto, JSON ou arquivo precisa entrar em `src/services/anonimizacao.js`, que protege os dados na homologação. Um teste falha enquanto ela não estiver lá.
