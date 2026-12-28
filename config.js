// Configuração da plataforma de ex-alunos do IBF.
//
// MODO DE TESTE LOCAL (como está agora, campos vazios):
// a plataforma funciona só neste aparelho. Adm cria o acesso de teste
// com e-mail e senha; aluno de exemplo entra com a matrícula IBF-EX01
// e a senha exemplo123, depois de carregar os exemplos. Dados guardados
// no navegador, senhas do aluno só como hash. Não cadastre dados reais.
//
// MODO PRODUÇÃO (config preenchido): adm entra com e-mail e senha e
// precisa estar listado em ibf_equipe; aluno entra com o número da
// matrícula e a senha definida pela equipe, e vê só a própria ficha e
// o catálogo de cursos (regras RLS da migração). Preencher abaixo com a
// URL do projeto e a chave pública (anon/publishable) do MESMO projeto
// já usado pelo aplicativo da Baluarte, depois de rodar
// migracao-ibf-ex-alunos.sql e instalar a função ibf-criar-acesso-aluno.
// A chave pública pode ficar no site: quem protege os dados são as
// regras de acesso do banco. Nunca colocar aqui chave secreta.
window.IBF_CONFIG = {
  supabaseUrl: "",
  supabaseAnonKey: ""
};
