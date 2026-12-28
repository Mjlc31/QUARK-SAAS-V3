# Especificação Técnica: melhorias por módulo, CRM e uso no celular

> **Status:** lote 1 pronto para `/build`
> **Gerada em:** 2026-12-27
> Não contém valores da empresa nem dados de clientes: o repositório é público.

## 1. Objetivo

Fazer o sistema dizer só a verdade e não perder trabalho, antes de ganhar recursos novos.
O estudo de uso mostrou três causas para o sistema ser pouco usado no dia a dia:

1. **Telas gravam em lugar nenhum.** O servidor Express não está publicado: todo `/api/*` responde 404, menos `/api/contratos`. Várias telas engolem o erro, guardam no navegador e avisam "salvo".
2. **Telas mostram números e clientes inventados** quando falta dado ou a rede falha.
3. **O CRM não cobra o próximo passo** e é difícil de operar com o polegar.

## 2. Usuários e contexto

- Sócios e vendedores, boa parte do tempo no iPhone (atalho na tela de início, 390 px).
- Clientes no portal, que abrem chamados e pedem serviços.

## 3. De onde vêm os dados

| Tela | Fonte hoje | Problema | Fonte depois do lote 1 |
| :--- | :--- | :--- | :--- |
| Financeiro & DRE | `financial_transactions` (função `get_financial_dre_summary`) | Só lançamentos pagos; a tela não diz isso | A mesma, com a fonte e o regime escritos na tela |
| Relatórios & BI: receita | Lançamentos **mais** valor dos negócios ganhos | Conta a mesma venda duas vezes e inclui lançamentos apagados | Só `financial_transactions` de receita, não apagados |
| Relatórios & BI: CAC, LTV | Contas com valores fixos de reserva | Número inventado quando falta dado | Conta real do período ou "Sem dado" |
| Relatórios & BI: vendedores | Tabela escrita à mão no código | Totalmente inventada | `opportunities` por responsável (`profiles`) |
| Relatórios & BI: meses | Mês sem o ano | Soma anos diferentes | Por mês, com ano; em "Tudo", por ano |
| Manutenção | Navegador e serviços fictícios | O que se cadastra não chega ao banco | `maintenance_services` e `client_intelligence` |
| Tickets | Navegador e chamados fictícios | Chamado do portal não chega à equipe | `support_tickets` e `ticket_messages` |
| Obras | `project_tracking`, com obras fictícias de reserva | Erro vira obra inventada | `project_tracking`, com erro visível |
| WhatsApp & IA | `whatsapp_messages`, com conversas fictícias de reserva | Botões que não funcionam | Histórico real, com o aviso de que não há conexão |

## 4. Requisitos

### 4.1 Lote 1 (P0)

**Dados reais**

- [x] **REQ-01 Relatórios & BI.** Reescrever com dados reais e escolha de período (ano atual, últimos 12 meses, tudo). Receita, margem bruta, ticket médio, conversão, CAC, receita por mês (com ano), origem dos leads e resultado por responsável. Sem dado, mostrar "Sem dado", nunca um valor de reserva. Cada bloco diz a fonte. O CSV usa os mesmos números.
- [x] **REQ-02 DRE.** Escrever na tela que a conta é por caixa (só lançamentos pagos) e avisar quando o período não tem despesa fixa lançada, porque o lucro aparece maior do que é.
- [x] **REQ-03 Manutenção.** Criar, concluir e excluir direto no banco. Mensagem de sucesso só depois da confirmação. Os números do mês são do mês. Sem serviços fictícios.
- [x] **REQ-04 Pós-venda.** Na tela de Manutenção, listar os clientes com manutenção prevista para os próximos 90 dias, com botões de WhatsApp e de agendar.
- [x] **REQ-05 Tickets da equipe.** Ler e gravar só no banco, sem chamados fictícios, com erro visível. Chamado urgente vence em 4 horas, como o de prioridade alta. O texto da resposta não se perde se falhar.
- [x] **REQ-06 Portal do cliente.** Abrir chamado, responder, pedir serviço e indicar amigo gravam no banco. Resgate de pontos não é mais simulado no navegador. Se falhar, o cliente vê o erro e o WhatsApp da empresa, nunca "enviado com sucesso".
- [x] **REQ-07 Obras.** Sem obras nem potência inventadas. Mostrar há quantos dias a obra está na etapa e destacar as paradas há 30 dias ou mais. Avançar só confirma depois do banco, inclusive em obra sem cliente do portal.
- [x] **REQ-08 WhatsApp & IA.** Sem conversas inventadas. Dizer que não há número conectado e esconder robô, QR Code, sugestão da IA e envio pelo servidor. Responder abre o WhatsApp do aparelho.
- [x] **REQ-09 Listas de clientes.** Nenhuma pessoa fictícia em busca de cliente, propostas ou catálogo.

**CRM**

- [x] **REQ-10 Próximo passo.** O cartão mostra o próximo passo e a data, em vermelho quando venceu.
- [x] **REQ-11 Fila do dia.** Filtros com contagem: "Atrasados e hoje", "Sem próximo passo", "Parados há 30 dias", "Viram a proposta".
- [x] **REQ-12 Mudança de etapa.** Se o negócio continua aberto e não tem próximo passo futuro, sugerir data e texto da cadência existente, na mesma gravação. Nunca sobrescrever um passo futuro escrito pela pessoa.
- [x] **REQ-13 Sem registro falso.** Não anotar "automação disparada" no histórico: nenhuma mensagem é enviada.
- [x] **REQ-14 Origem obrigatória** em nova oportunidade.

**Celular (390 px)**

- [x] **REQ-15 CRM.** Uma etapa por vez, em largura total, trocada por abas com contagem. Mudar de etapa pelo cartão, sem arrastar. WhatsApp e ligar com um toque.
- [x] **REQ-16 Propostas.** Resumo compacto, lista visível na primeira tela, enviar pelo WhatsApp com o link pela linha, e filtro "Vistas" pelas visualizações reais.
- [ ] **REQ-17 Contratos.** Atalho na barra de baixo e ações com alvo de toque confortável. *Parcial: o atalho está neste lote; as ações estão em `fix/contratos-assinatura`.*
- [ ] **REQ-18 Toque.** Botões de ação de CRM, propostas e contratos com pelo menos 44 px de altura no celular. *Parcial: restam 14 controles menores no formulário de proposta; os de Contratos estão em `fix/contratos-assinatura`.*
- [x] **REQ-19 Tarefas e Início.** O painel "Precisa de Atenção" mostra 3 itens no celular, com "ver todos", para não empurrar as tarefas para baixo.

### 4.2 Próximos lotes (P1, fora deste)

- Contratos: gerar PDF, aviso de contrato parado sem assinatura.
- Propostas: avisar o vendedor quando o cliente abre; validade que expira sozinha.
- Faturas do site: cartões no celular e botão "Criar lead" para a fatura que não virou lead.
- Obras: prazo por etapa, fotos e responsável.
- Tarefas: reagendar em lote, recorrência.
- Financeiro: contas a pagar e a receber, despesa fixa recorrente, alíquota salva.
- WhatsApp: conexão real, depende de publicar a Evolution API ou contratar a API oficial.

### 4.3 O que NÃO fazer

- Nenhuma mudança de tabela ou de regra de acesso. A única migração corrige três gatilhos (ver seção 6).
- Não republicar o servidor Express nem criar rotas novas.
- Não apagar nem corrigir dados reais em produção.
- Não mudar o login do portal.
- Não mudar cálculo de proposta, comissão ou contrato.

## 5. Casos extremos

| Cenário | Comportamento |
| :--- | :--- |
| Rede cai ao salvar | Erro claro, formulário continua aberto com o que foi digitado |
| Banco recusa sem erro (0 linhas) | Tratado como falha |
| Lista vazia de verdade | "Nenhum registro", nunca exemplo |
| Registro preso no navegador por falha antiga | Oferecido para envio ao banco; nunca apagado em silêncio. Exemplos fictícios são ignorados |
| Período sem vendas | CAC, ticket e conversão mostram "Sem dado" |
| Negócio ganho sem valor | Entra na contagem, e a tela avisa quantos estão sem valor |
| Cliente sem telefone | Botões de WhatsApp e ligar não aparecem |
| Mudar para "Perdido" no celular | Continua pedindo o motivo |

## 6. Restrições técnicas

- React 18, TypeScript, Tailwind v4, TanStack Query, Supabase com RLS. Sem dependência nova.
- As regras de acesso atuais já permitem as gravações: equipe por `is_team_member()`, cliente por `get_client_profile_id()`.
- **Migração `20261227180000_gravar_manutencao_e_chamados`**: os gatilhos de `maintenance_services`, `support_tickets` e `maintenance_alerts` leem `auth.users`, que o usuário logado não pode ler. Por isso toda gravação feita pelo app nessas tabelas falha hoje. A migração tira essa leitura; precisa ser aplicada antes ou junto da publicação.
- **Portal:** as telas de pedido, chamado e resgate são as publicadas em 28/12 (#63 e #73). Este lote só troca o envio do chamado, que ia para `/api/tickets` (404 em produção), por gravação direta no banco, e mostra a resposta da equipe.
- Contas dos relatórios em função pura, com teste.
- `/clientes`, `/intelligence` e `/maintenance-alerts` são redirecionadas: as telas antigas (`ClientCatalog`, `ClientIntelligence`, `MaintenanceAlerts`) não abrem mais e saem em outro PR.
- Contratos: as mudanças de `Contracts.tsx` vão na correção já pronta (`fix/contratos-assinatura`), para não haver conflito.

## 7. Definição de concluído

- [x] `tsc` sem erros, testes do backend e build de produção passando.
- [x] Testes de tela com banco simulado para cada requisito que grava, no caminho certo e no de falha.
- [x] Nenhum nome fictício no pacote de produção das telas do lote (resta `UtilityRobot`, fora do lote).
- [x] Medição de toque no celular antes e depois.
- [x] `/review` e `/code-review` sem achado grave aberto.
- [ ] Commit, PR e publicação só com o ok do Arthur.
