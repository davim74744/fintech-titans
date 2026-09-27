# AWS Guidance

Fonte: [aws/agent-toolkit-for-aws](https://raw.githubusercontent.com/aws/agent-toolkit-for-aws/refs/heads/main/rules/aws-agent-rules.md), adicionado ao configurar o Agent Toolkit for AWS nesta sessão. O outro arquivo de regras oficial (`aws-starter-rules.md`) foi deliberadamente **não** incluído — assume o modelo mais novo de conta AWS "por projeto" (social login, spend limits, terminologia "project"/"team member"), que não é o tipo de conta usada aqui (conta numerada tradicional, `346327718536`).

- Onde estas regras da AWS conflitarem com as instruções do próprio projeto, as instruções do projeto têm precedência.
- Preferir o AWS MCP Server para interações com a AWS — oferece execução sandboxed, observabilidade e log de auditoria. Se indisponível, usar o AWS CLI diretamente.
- Antes de começar uma tarefa, checar se existe uma skill da AWS relevante. Carregar a skill com `retrieve_skill` e preferir sua orientação em vez de conhecimento geral.
- Quando incerto sobre detalhes específicos da AWS (parâmetros de API, permissões, limites, códigos de erro), verificar contra a documentação em vez de adivinhar. Declarar a incerteza explicitamente se não for possível confirmar.
- Ao criar infraestrutura, preferir infraestrutura como código (AWS CDK ou CloudFormation) a comandos diretos do CLI.
- Ao trabalhar com infraestrutura, seguir os princípios do AWS Well-Architected Framework.
- Não usar travessão (em dash) em nomes ou descrições de recursos AWS. Usar hífen.

## Segurança de segredos

- Carregar a skill `aws-secrets-manager` **antes** de qualquer tarefa envolvendo segredo, credencial, chave de API, token ou senha. **Nunca** chamar `secretsmanager get-secret-value` ou `batch-get-secret-value`, nem acessar o daemon do Secrets Manager Agent diretamente. Usar `{{resolve:secretsmanager:secret-id:SecretString:json-key}}` com `asm-exec`, pra o segredo resolver em runtime sem nunca entrar no contexto do agente.
