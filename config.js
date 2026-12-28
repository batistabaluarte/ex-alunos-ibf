// Configuração da plataforma de ex-alunos do IBF.
//
// MODO DE TESTE LOCAL (como está agora, campos vazios):
// a plataforma funciona só neste aparelho, com login criado na primeira
// entrada e dados guardados no navegador. Serve para testar sem risco.
// Não cadastre dados reais de ex-alunos neste modo.
//
// MODO EQUIPE (produção): depois de rodar migracao-ibf-ex-alunos.sql no
// Supabase e autorizar as contas da equipe, preencher abaixo com a URL do
// projeto e a chave pública (anon/publishable) do MESMO projeto já usado
// pelo aplicativo da Baluarte. A chave pública pode ficar no site: quem
// protege os dados são as regras de acesso (RLS) da migração, que só
// liberam as tabelas do IBF para contas listadas em ibf_equipe.
// Nunca colocar aqui chave secreta/service_role.
window.IBF_CONFIG = {
  supabaseUrl: "",
  supabaseAnonKey: ""
};
