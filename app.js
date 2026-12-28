"use strict";
/* Plataforma de Ex-Alunos do IBF
   Dois acessos: aluno (matrícula + senha, vê só os próprios dados) e
   equipe/adm (e-mail + senha). A matrícula é o número da carteirinha.
   Reciclagem = atualização de curso já feito (correção de Junio).
   Dois modos:
   - Teste local (config.js vazio): dados só neste aparelho, senhas do
     aluno guardadas como hash. Para testar sem risco.
   - Produção (config.js preenchido): Supabase Auth + tabelas ibf_*
     protegidas por RLS. Adm listado em ibf_equipe vê tudo; aluno só lê
     a própria ficha e o catálogo de cursos. */

/* ---------- lógica pura (testável) ---------- */
function hojeISO(d){ d=d||new Date(); return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0"); }
function parseDataISO(s){
  if(!s) return null;
  s=String(s).trim();
  var m=s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if(m) return new Date(+m[1],+m[2]-1,+m[3]);
  m=s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if(m) return new Date(+m[3],+m[2]-1,+m[1]);
  return null;
}
function dataParaISO(s){ var d=parseDataISO(s); return d?hojeISO(d):""; }
function formatarData(s){ var d=parseDataISO(s); if(!d) return "—";
  return String(d.getDate()).padStart(2,"0")+"/"+String(d.getMonth()+1).padStart(2,"0")+"/"+d.getFullYear(); }
function somarAnos(iso,anos){ var d=parseDataISO(iso); if(!d) return "";
  var r=new Date(d.getFullYear()+anos,d.getMonth(),d.getDate());
  if(r.getMonth()!==d.getMonth()) r=new Date(d.getFullYear()+anos,d.getMonth()+1,0); /* 29/02 -> 28/02 */
  return hojeISO(r); }
function somarMeses(iso,meses){ var d=parseDataISO(iso); if(!d) return "";
  var r=new Date(d.getFullYear(),d.getMonth()+meses,d.getDate());
  if(r.getDate()!==d.getDate()) r=new Date(d.getFullYear(),d.getMonth()+meses+1,0);
  return hojeISO(r); }
function diasEntre(isoA,isoB){ var a=parseDataISO(isoA),b=parseDataISO(isoB); if(!a||!b) return null;
  return Math.round((b-a)/86400000); }
function validadeDe(r){ var base=r.ultima_renovacao||r.data_emissao; return base?somarAnos(base,1):""; }
function situacaoDe(r,hoje){ hoje=hoje||hojeISO(); var v=validadeDe(r); if(!v) return "vencida";
  var dias=diasEntre(hoje,v);
  if(dias<0) return "vencida";
  if(dias<=30) return "vencendo";
  return "em-dia"; }
function revisaoPendente(r,hoje){ hoje=hoje||hojeISO();
  if(!r.ultima_atualizacao) return true;
  return diasEntre(somarMeses(r.ultima_atualizacao,6),hoje)>0; }
function soDigitos(s){ return String(s||"").replace(/\D/g,""); }
function linkWhatsApp(telefone,mensagem){
  var d=soDigitos(telefone);
  if(d.length===10||d.length===11) d="55"+d;
  if(d.length<12) return "";
  return "https://wa.me/"+d+"?text="+encodeURIComponent(mensagem||"");
}
function primeiroNome(nome){ return String(nome||"").trim().split(/\s+/)[0]||""; }
function mensagemRenovacao(r){
  var v=formatarData(validadeDe(r));
  var sit=situacaoDe(r);
  var trecho=sit==="vencida" ? "venceu em "+v : "vence em "+v;
  return "Graça e Paz, "+primeiroNome(r.nome)+"! Aqui é da equipe do IBF. "+
    "Sua carteirinha de ex-aluno "+trecho+" e já pode ser renovada para mais um ano. "+
    "Podemos confirmar seus dados e fazer a renovação? Fique na fé!";
}
function mensagemRevisao(r){
  return "Graça e Paz, "+primeiroNome(r.nome)+"! Aqui é da equipe do IBF. "+
    "Estamos fazendo a revisão semestral dos dados dos ex-alunos. "+
    "Você pode confirmar se seu telefone, e-mail e endereço continuam os mesmos? Fique na fé!";
}
function normalizarTexto(s){ return String(s||"").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,""); }
function correspondeBusca(r,termo){
  termo=normalizarTexto(termo).trim(); if(!termo) return true;
  var digitos=soDigitos(termo);
  if(normalizarTexto(r.nome).includes(termo)) return true;
  if(digitos && soDigitos(r.cpf).includes(digitos)) return true;
  if(normalizarTexto(r.numero_carteirinha).includes(termo)) return true;
  return false;
}
function filtrarRegistros(lista,f,hoje){
  return lista.filter(function(r){
    if(f.status && situacaoDe(r,hoje)!==f.status) return false;
    if(f.curso && r.curso!==f.curso && !cursosFeitosDe(r,[]).some(function(c){return c.nome===f.curso;})) return false;
    if(f.ano && String(r.ano_conclusao||"")!==String(f.ano)) return false;
    if(f.somenteRevisao && !revisaoPendente(r,hoje)) return false;
    if(f.somenteVencidosVencendo){ var s=situacaoDe(r,hoje); if(s==="em-dia") return false; }
    return correspondeBusca(r,f.busca||"");
  }).sort(function(a,b){
    var va=validadeDe(a)||"9999", vb=validadeDe(b)||"9999";
    return va<vb?-1:va>vb?1:normalizarTexto(a.nome).localeCompare(normalizarTexto(b.nome));
  });
}
function contagens(lista,hoje){
  var c={total:lista.length,"em-dia":0,vencendo:0,vencida:0,revisao:0};
  lista.forEach(function(r){ c[situacaoDe(r,hoje)]++; if(revisaoPendente(r,hoje)) c.revisao++; });
  return c;
}
function renovarRegistro(r,hoje){
  hoje=hoje||hojeISO();
  var copia=Object.assign({},r);
  copia.historico=(r.historico||[]).slice();
  copia.historico.push({data:hoje,validade_anterior:validadeDe(r),nova_validade:somarAnos(hoje,1)});
  copia.ultima_renovacao=hoje;
  copia.ultima_atualizacao=hoje;
  return copia;
}
/* CSV */
function escaparCSV(v){ v=v==null?"":String(v);
  return /[";\n]/.test(v) ? '"'+v.replace(/"/g,'""')+'"' : v; }
var COLUNAS_CSV=["nome","cpf","telefone","email","endereco","curso","modulo","ano_conclusao","data_conclusao","numero_carteirinha","data_emissao","ultima_atualizacao","observacoes"];
function gerarCSV(lista){
  var linhas=[COLUNAS_CSV.concat(["cursos_feitos","validade","situacao"]).join(";")];
  lista.forEach(function(r){
    var vals=COLUNAS_CSV.map(function(c){ return escaparCSV(r[c]); });
    vals.push(escaparCSV(cursosFeitosDe(r,[]).map(function(c){return c.nome+(c.ano?" ("+c.ano+")":"");}).join(", ")));
    vals.push(formatarData(validadeDe(r)));
    vals.push({"em-dia":"Em dia","vencendo":"Vencendo","vencida":"Vencida"}[situacaoDe(r)]);
    linhas.push(vals.join(";"));
  });
  return "\ufeff"+linhas.join("\r\n");
}
function modeloCSV(){
  return "\ufeff"+COLUNAS_CSV.join(";")+"\r\n"+
    ["Maria Exemplo da Silva","000.000.000-00","(31) 90000-0000","maria@exemplo.com","Rua Exemplo, 100, Centro, Belo Horizonte/MG",
     "Teologia","FUNDAMENTAL","2024","15/06/2024","IBF-0001","10/01/2026","10/01/2026","Linha de exemplo: apague antes de importar"].map(escaparCSV).join(";")+"\r\n";
}
function dividirLinhaCSV(linha,sep){
  var campos=[],atual="",aspas=false;
  for(var i=0;i<linha.length;i++){
    var ch=linha[i];
    if(aspas){
      if(ch==='"'){ if(linha[i+1]==='"'){ atual+='"'; i++; } else aspas=false; }
      else atual+=ch;
    }else if(ch==='"') aspas=true;
    else if(ch===sep){ campos.push(atual); atual=""; }
    else atual+=ch;
  }
  campos.push(atual);
  return campos.map(function(c){ return c.trim(); });
}
function analisarCSV(texto){
  texto=String(texto||"").replace(/^\ufeff/,"");
  var linhas=texto.split(/\r\n|\n|\r/).filter(function(l){ return l.trim()!==""; });
  if(!linhas.length) return {registros:[],ignoradas:0,erro:"Arquivo vazio."};
  var sep=linhas[0].includes(";")?";":",";
  var cab=dividirLinhaCSV(linhas[0],sep).map(function(c){ return normalizarTexto(c).replace(/\s+/g,"_"); });
  var mapa={nome:"nome",nome_completo:"nome",cpf:"cpf",telefone:"telefone",whatsapp:"telefone",celular:"telefone",
    email:"email",e_mail:"email",endereco:"endereco",curso:"curso",curso_concluido:"curso",
    ano_conclusao:"ano_conclusao",ano_de_conclusao:"ano_conclusao",ano:"ano_conclusao",data_conclusao:"data_conclusao",conclusao:"data_conclusao",modulo:"modulo",
    numero_carteirinha:"numero_carteirinha",carteirinha:"numero_carteirinha",numero_da_carteirinha:"numero_carteirinha",
    data_emissao:"data_emissao",emissao:"data_emissao",ultima_atualizacao:"ultima_atualizacao",
    observacoes:"observacoes",observacao:"observacoes"};
  if(cab.indexOf("nome")<0 && cab.indexOf("nome_completo")<0)
    return {registros:[],ignoradas:0,erro:"Não encontrei a coluna nome. Use o modelo CSV da plataforma."};
  var registros=[],ignoradas=0;
  for(var i=1;i<linhas.length;i++){
    var campos=dividirLinhaCSV(linhas[i],sep);
    var r={nome:"",cpf:"",telefone:"",email:"",endereco:"",curso:"",ano_conclusao:null,
      numero_carteirinha:"",data_emissao:"",ultima_renovacao:"",ultima_atualizacao:hojeISO(),
      foto:"",observacoes:"",exemplo:false,historico:[],cursos_concluidos:[],user_id:"",senha_hash:""};
    cab.forEach(function(col,idx){ var destino=mapa[col]; if(destino) r[destino]=campos[idx]||""; });
    if(!r.nome){ ignoradas++; continue; }
    r.ano_conclusao=r.ano_conclusao?parseInt(r.ano_conclusao,10)||null:null;
    r.data_conclusao=dataParaISO(r.data_conclusao)||"";
    if(r.curso) r.cursos_concluidos=[{curso_id:"",nome:r.curso,modulo:(r.modulo||"").toUpperCase(),
      ano:r.ano_conclusao||(r.data_conclusao?parseInt(r.data_conclusao.slice(0,4),10):null),
      data_conclusao:r.data_conclusao,ultima_reciclagem:"",historico_reciclagem:[]}];
    r.data_emissao=dataParaISO(r.data_emissao)||hojeISO();
    r.ultima_atualizacao=dataParaISO(r.ultima_atualizacao)||hojeISO();
    registros.push(r);
  }
  return {registros:registros,ignoradas:ignoradas,erro:""};
}
function registrosExemplo(hoje){
  hoje=hoje||hojeISO();
  function diasAtras(n){ var d=parseDataISO(hoje); d.setDate(d.getDate()-n); return hojeISO(d); }
  var base=[
    ["EXEMPLO Ana Beatriz Souza","Teologia",2023,"IBF-EX01",diasAtras(400),diasAtras(400),[["Teologia",900,"FUNDAMENTAL"],["Capelania",200,""]]],
    ["EXEMPLO Carlos Eduardo Lima","Capelania",2024,"IBF-EX02",diasAtras(380),diasAtras(30),[["Capelania",700,""]]],
    ["EXEMPLO Fernanda Rocha Alves","Missões",2024,"IBF-EX03",diasAtras(355),diasAtras(200),[["Teologia",1000,"FUNDAMENTAL"],["Teologia",700,"INTERMEDIÁRIO"],["Missões",800,""]]],
    ["EXEMPLO José Miguel Santos","Teologia",2022,"IBF-EX04",diasAtras(340),diasAtras(10),[["Teologia",1200,"FUNDAMENTAL"],["Teologia",900,"INTERMEDIÁRIO"],["Teologia",600,"AVANÇADO"]]],
    ["EXEMPLO Patrícia Gomes Ferreira","Educação Cristã",2025,"IBF-EX05",diasAtras(120),diasAtras(120),[["Teologia",750,"FUNDAMENTAL"],["Educação Cristã",560,""]]],
    ["EXEMPLO Rafael Teixeira Melo","Capelania",2025,"IBF-EX06",diasAtras(20),diasAtras(20),[["Capelania",120,""]]]
  ];
  return base.map(function(b,i){
    return {nome:b[0],cpf:"000.000.000-0"+i,telefone:"(31) 90000-000"+i,
      email:"exemplo"+(i+1)+"@exemplo.com",endereco:"Rua de Exemplo, "+(100+i)+", Belo Horizonte/MG",
      curso:b[1],ano_conclusao:b[2],numero_carteirinha:b[3],data_emissao:b[4],
      ultima_renovacao:"",ultima_atualizacao:b[5],foto:"",
      observacoes:"Cadastro fictício de exemplo. Remova em Importar / Exportar.",
      exemplo:true,historico:[],user_id:"",senha_hash:"",
      cursos_concluidos:b[6].map(function(c){var dc=diasAtras(c[1]);
        return {curso_id:"",nome:c[0],modulo:c[2]||"",ano:parseInt(dc.slice(0,4),10),data_conclusao:dc,
          ultima_reciclagem:"",historico_reciclagem:[]};})};
  });
}

/* ----- matrícula, cursos e reciclagem ----- */
/* Regra de Junio (28/12/2026): a reciclagem, atualização de curso já
   feito, fica aberta 1 ano e 6 meses depois da conclusão daquele curso
   por aquele aluno. Depois de feita, o prazo conta de novo da data da
   reciclagem. Para mudar o prazo no futuro, basta trocar este número. */
var PRAZO_RECICLAGEM_MESES=18;
/* Regra de Junio (28/12/2026): curso de módulos segue FUNDAMENTAL,
   INTERMEDIÁRIO, AVANÇADO. O módulo seguinte fica aberto logo após a
   conclusão do módulo anterior, sem espera. */
var MODULOS=["FUNDAMENTAL","INTERMEDIÁRIO","AVANÇADO"];
function normalizarMatricula(s){ return String(s||"").trim().toUpperCase().replace(/\s+/g,""); }
function emailAluno(matricula){
  var slug=normalizarMatricula(matricula).toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-+|-+$/g,"");
  return slug ? "aluno."+slug+"@aluno.batistabaluarte.com.br" : "";
}
function gerarSenhaProvisoria(){
  var letras="ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
  var senha="";
  for(var i=0;i<10;i++) senha+=letras[Math.floor(Math.random()*letras.length)];
  return senha;
}
function cursosExemplo(){
  return [
    {nome:"Teologia",tipo:"modular",descricao:"Formação teológica completa do IBF, em módulos.",reciclagem_aberta:true,
     reciclagem_obs:"Procure a equipe para se inscrever na turma de atualização.",prerequisito_id:"",exemplo:true},
    {nome:"Capelania",tipo:"simples",descricao:"Preparo para o serviço de capelania.",reciclagem_aberta:false,
     reciclagem_obs:"",prerequisito_id:"",exemplo:true},
    {nome:"Missões",tipo:"simples",descricao:"Formação missionária e transcultural.",reciclagem_aberta:true,
     reciclagem_obs:"Fale com a equipe para fazer a atualização.",prerequisito_id:"",exemplo:true},
    {nome:"Educação Cristã",tipo:"simples",descricao:"Ensino e discipulado na igreja local.",reciclagem_aberta:false,
     reciclagem_obs:"",prerequisito_nome:"Teologia",prerequisito_id:"",exemplo:true},
    {nome:"História de Israel",tipo:"simples",descricao:"História do povo de Israel e contexto bíblico.",reciclagem_aberta:false,
     reciclagem_obs:"",prerequisito_id:"",exemplo:true},
    {nome:"Aconselhamento Cristão",tipo:"simples",descricao:"Escuta, cuidado e aconselhamento pastoral.",reciclagem_aberta:false,
     reciclagem_obs:"",prerequisito_nome:"Capelania",prerequisito_id:"",exemplo:true}
  ];
}
function acharCurso(catalogo,ref){
  if(!ref) return null;
  return (catalogo||[]).find(function(c){
    return (ref.curso_id && String(c.id)===String(ref.curso_id)) ||
           normalizarTexto(c.nome)===normalizarTexto(ref.nome||ref);
  })||null;
}
function baseReciclagem(c){
  if(c.ultima_reciclagem) return c.ultima_reciclagem;
  if(c.data_conclusao) return c.data_conclusao;
  if(c.ano) return c.ano+"-12-31"; /* só o ano: conta do fim do ano, sem abrir antes da hora */
  return "";
}
function reciclagemInfo(c,hoje){
  hoje=hoje||hojeISO();
  var base=baseReciclagem(c);
  if(!base) return {aberta:false,abre_em:"",base:"",sem_data:true};
  var abre=somarMeses(base,PRAZO_RECICLAGEM_MESES);
  return {aberta:diasEntre(abre,hoje)>=0,abre_em:abre,base:base,sem_data:false,
    so_ano:!c.ultima_reciclagem&&!c.data_conclusao&&!!c.ano};
}
function montarFeito(c,cat,hoje){
  var info=reciclagemInfo(c,hoje);
  return {curso_id:cat?cat.id:(c.curso_id||""),nome:cat?cat.nome:c.nome,modulo:c.modulo||"",
    ano:c.ano||(c.data_conclusao?parseInt(c.data_conclusao.slice(0,4),10):null),
    data_conclusao:c.data_conclusao||"",ultima_reciclagem:c.ultima_reciclagem||"",
    historico_reciclagem:c.historico_reciclagem||[],
    descricao:cat?(cat.descricao||""):"",reciclagem_obs:cat?(cat.reciclagem_obs||""):"",
    reciclagem_aberta:info.aberta,reciclagem_abre_em:info.abre_em,
    reciclagem_sem_data:info.sem_data,reciclagem_so_ano:!!info.so_ano};
}
function cursosFeitosDe(r,catalogo,hoje){
  var feitos=[],vistos={};
  (r.cursos_concluidos||[]).forEach(function(c){
    var nome=c.nome||""; if(!nome) return;
    var chave=normalizarTexto(nome)+"|"+(c.modulo||""); if(vistos[chave]) return; vistos[chave]=true;
    feitos.push(montarFeito(c,acharCurso(catalogo||[],c),hoje));
  });
  if(r.curso && !vistos[normalizarTexto(r.curso)+"|"] &&
     !(r.cursos_concluidos||[]).some(function(c){return normalizarTexto(c.nome)===normalizarTexto(r.curso);})){
    feitos.push(montarFeito({curso_id:"",nome:r.curso,modulo:"",ano:r.ano_conclusao||null,
      data_conclusao:r.data_conclusao||"",ultima_reciclagem:"",historico_reciclagem:[]},
      acharCurso(catalogo||[],{nome:r.curso}),hoje));
  }
  return feitos.sort(function(a,b){
    return String(a.data_conclusao||a.ano||"").localeCompare(String(b.data_conclusao||b.ano||""))||
      a.nome.localeCompare(b.nome); });
}
function registrarReciclagem(r,nomeCurso,hoje,modulo){
  hoje=hoje||hojeISO();
  var copia=Object.assign({},r);
  copia.cursos_concluidos=(r.cursos_concluidos||[]).map(function(c){
    if(normalizarTexto(c.nome)!==normalizarTexto(nomeCurso)) return c;
    if(modulo!==undefined && (c.modulo||"")!==modulo) return c;
    var novo=Object.assign({},c);
    novo.historico_reciclagem=(c.historico_reciclagem||[]).slice();
    novo.historico_reciclagem.push({data:hoje});
    novo.ultima_reciclagem=hoje;
    return novo;
  });
  if(!(r.cursos_concluidos||[]).length && r.curso &&
     normalizarTexto(r.curso)===normalizarTexto(nomeCurso)){
    copia.cursos_concluidos=[{curso_id:"",nome:r.curso,ano:r.ano_conclusao||null,
      data_conclusao:r.data_conclusao||"",ultima_reciclagem:hoje,
      historico_reciclagem:[{data:hoje}]}];
  }
  copia.ultima_atualizacao=hoje;
  return copia;
}
function visaoAluno(r,catalogo,hoje){
  catalogo=catalogo||[];
  var feitos=cursosFeitosDe(r,catalogo,hoje);
  var nomesFeitos={};
  feitos.forEach(function(c){ nomesFeitos[normalizarTexto(c.nome)]=true; });
  var reciclagem=feitos.filter(function(c){ return c.reciclagem_aberta; });
  var aindaPode=[];
  catalogo.forEach(function(c){
    var pre=null;
    if(c.prerequisito_id) pre=(catalogo.find(function(x){return String(x.id)===String(c.prerequisito_id);})||{}).nome||null;
    if(!pre && c.prerequisito_nome) pre=c.prerequisito_nome;
    var preFeito=pre?feitos.some(function(f){return normalizarTexto(f.nome)===normalizarTexto(pre);}):true;
    if(c.tipo==="modular"){
      var feitosModulo={};
      feitos.forEach(function(f){
        if(normalizarTexto(f.nome)===normalizarTexto(c.nome)&&f.modulo) feitosModulo[f.modulo]=true;
      });
      var proximoLiberado=true;
      MODULOS.forEach(function(modulo){
        if(feitosModulo[modulo]) return;
        aindaPode.push({curso_id:c.id||"",nome:c.nome,modulo:modulo,tipo:"modular",
          descricao:c.descricao||"",prerequisito:pre,prerequisito_feito:preFeito,
          liberado:proximoLiberado,
          aguardando:proximoLiberado?"":"Aguardando conclusão do módulo anterior"});
        proximoLiberado=false;
      });
    }else if(!nomesFeitos[normalizarTexto(c.nome)]){
      aindaPode.push({curso_id:c.id||"",nome:c.nome,modulo:"",tipo:"simples",
        descricao:c.descricao||"",prerequisito:pre,prerequisito_feito:preFeito,
        liberado:true,aguardando:""});
    }
  });
  aindaPode.sort(function(a,b){
    return a.nome.localeCompare(b.nome)||
      MODULOS.indexOf(a.modulo)-MODULOS.indexOf(b.modulo); });
  return {nome:r.nome,matricula:r.numero_carteirinha||"",validade:validadeDe(r),
    situacao:situacaoDe(r,hoje),feitos:feitos,reciclagem:reciclagem,aindaPode:aindaPode};
}
function selecionarProprioRegistro(lista,matricula){
  var alvo=normalizarMatricula(matricula); if(!alvo) return null;
  return (lista||[]).find(function(r){ return normalizarMatricula(r.numero_carteirinha)===alvo; })||null;
}
function matriculaDuplicada(lista,matricula,idIgnorar){
  var alvo=normalizarMatricula(matricula); if(!alvo) return false;
  return (lista||[]).some(function(r){
    return normalizarMatricula(r.numero_carteirinha)===alvo && String(r.id)!==String(idIgnorar||"");
  });
}

if(typeof module!=="undefined" && module.exports){
  module.exports={hojeISO,parseDataISO,dataParaISO,formatarData,somarAnos,somarMeses,diasEntre,
    validadeDe,situacaoDe,revisaoPendente,linkWhatsApp,mensagemRenovacao,mensagemRevisao,
    correspondeBusca,filtrarRegistros,contagens,renovarRegistro,gerarCSV,modeloCSV,analisarCSV,registrosExemplo,
    normalizarMatricula,emailAluno,gerarSenhaProvisoria,cursosExemplo,cursosFeitosDe,visaoAluno,selecionarProprioRegistro,matriculaDuplicada,
    PRAZO_RECICLAGEM_MESES,MODULOS,reciclagemInfo,registrarReciclagem};
}

/* ---------- navegador ---------- */
if(typeof document!=="undefined"){
(function(){
var cfg=(typeof window!=="undefined" && window.IBF_CONFIG)||{};
var MODO_EQUIPE=!!(cfg.supabaseUrl && cfg.supabaseAnonKey);
var CHAVE_DADOS="ibf-ex-alunos-dados-v1";
var CHAVE_CONTA="ibf-ex-alunos-conta-local-v1";
var CHAVE_SESSAO="ibf-ex-alunos-sessao-v1";
var CHAVE_CURSOS="ibf-ex-alunos-cursos-v1";
var SENHA_EXEMPLO="exemplo123";
var estado={registros:[],cursos:[],aba:"lista",usuario:"",token:"",tipoAcesso:"aluno",aluno:null};

function $(id){ return document.getElementById(id); }
function esc(s){ return String(s==null?"":s).replace(/[&<>"']/g,function(c){
  return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]; }); }
function toast(msg){ var t=$("toast"); t.textContent=msg; t.hidden=false;
  clearTimeout(t._timer); t._timer=setTimeout(function(){ t.hidden=true; },3600); }
function novoId(){ return "local-"+Date.now()+"-"+Math.random().toString(36).slice(2,9); }
async function sha256(texto){
  if(window.crypto && crypto.subtle && crypto.subtle.digest){
    var buf=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(texto));
    return Array.from(new Uint8Array(buf)).map(function(b){ return b.toString(16).padStart(2,"0"); }).join("");
  }
  /* reserva para contexto sem criptografia do navegador (só modo de teste local) */
  var h1=0x811c9dc5,h2=0x01000193;
  for(var i=0;i<texto.length;i++){ h1=Math.imul(h1^texto.charCodeAt(i),0x01000193);
    h2=Math.imul(h2+texto.charCodeAt(i)*(i+7),0x85ebca6b); }
  return "reserva-"+(h1>>>0).toString(16)+"-"+(h2>>>0).toString(16);
}

/* ----- armazenamento ----- */
var lojaLocal={
  listar:function(){ try{ return JSON.parse(localStorage.getItem(CHAVE_DADOS)||"[]"); }catch(e){ return []; } },
  salvarTodos:function(lista){ localStorage.setItem(CHAVE_DADOS,JSON.stringify(lista)); },
  inserir:async function(r){ r.id=novoId(); var l=lojaLocal.listar(); l.push(r); lojaLocal.salvarTodos(l); return r; },
  atualizar:async function(r){ var l=lojaLocal.listar().map(function(x){ return x.id===r.id?r:x; });
    lojaLocal.salvarTodos(l); return r; },
  excluir:async function(id){ lojaLocal.salvarTodos(lojaLocal.listar().filter(function(x){ return x.id!==id; })); },
  listarCursos:function(){ try{ return JSON.parse(localStorage.getItem(CHAVE_CURSOS)||"[]"); }catch(e){ return []; } },
  salvarCursos:function(lista){ localStorage.setItem(CHAVE_CURSOS,JSON.stringify(lista)); },
  inserirCurso:async function(c){ c.id=novoId(); var l=lojaLocal.listarCursos(); l.push(c); lojaLocal.salvarCursos(l); return c; },
  atualizarCurso:async function(c){ lojaLocal.salvarCursos(lojaLocal.listarCursos().map(function(x){ return x.id===c.id?c:x; })); return c; },
  excluirCurso:async function(id){ lojaLocal.salvarCursos(lojaLocal.listarCursos().filter(function(x){ return x.id!==id; })); }
};
function paraBanco(r){
  return {nome:r.nome,cpf:r.cpf||"",telefone:r.telefone||"",email:r.email||"",endereco:r.endereco||"",
    curso:r.curso||"",ano_conclusao:r.ano_conclusao||null,numero_carteirinha:r.numero_carteirinha||"",
    data_emissao:r.data_emissao||null,ultima_renovacao:r.ultima_renovacao||null,
    ultima_atualizacao:r.ultima_atualizacao||hojeISO(),foto:r.foto||"",observacoes:r.observacoes||"",
    exemplo:!!r.exemplo,historico:r.historico||[],
    cursos_concluidos:r.cursos_concluidos||[],data_conclusao:r.data_conclusao||null,
    atualizado_em:new Date().toISOString()};
}
function doBanco(r){
  return Object.assign({},r,{data_emissao:r.data_emissao||"",ultima_renovacao:r.ultima_renovacao||"",
    ultima_atualizacao:r.ultima_atualizacao||"",ano_conclusao:r.ano_conclusao||null,
    historico:r.historico||[],cursos_concluidos:r.cursos_concluidos||[],
    data_conclusao:r.data_conclusao||"",user_id:r.user_id||"",senha_hash:""});
}
async function apiBanco(metodo,caminho,corpo){
  var resp=await fetch(cfg.supabaseUrl.replace(/\/$/,"")+"/rest/v1/"+caminho,{
    method:metodo,
    headers:{apikey:cfg.supabaseAnonKey,Authorization:"Bearer "+estado.token,
      "Content-Type":"application/json",Prefer:"return=representation"},
    body:corpo?JSON.stringify(corpo):undefined
  });
  if(!resp.ok) throw new Error("O banco recusou a operação ("+resp.status+"). Confira seu acesso e se a matrícula não está repetida.");
  var texto=await resp.text();
  return texto?JSON.parse(texto):null;
}
var lojaEquipe={
  listar:async function(){ var l=await apiBanco("GET","ibf_ex_alunos?select=*&order=nome.asc"); return l.map(doBanco); },
  inserir:async function(r){ var l=await apiBanco("POST","ibf_ex_alunos",paraBanco(r)); return doBanco(l[0]); },
  atualizar:async function(r){ var l=await apiBanco("PATCH","ibf_ex_alunos?id=eq."+encodeURIComponent(r.id),paraBanco(r)); return doBanco(l[0]); },
  excluir:async function(id){ await apiBanco("DELETE","ibf_ex_alunos?id=eq."+encodeURIComponent(id)); },
  listarCursos:async function(){ return await apiBanco("GET","ibf_cursos?select=*&order=nome.asc"); },
  inserirCurso:async function(c){ var l=await apiBanco("POST","ibf_cursos",cursoParaBanco(c)); return l[0]; },
  atualizarCurso:async function(c){ var l=await apiBanco("PATCH","ibf_cursos?id=eq."+encodeURIComponent(c.id),cursoParaBanco(c)); return l[0]; },
  excluirCurso:async function(id){ await apiBanco("DELETE","ibf_cursos?id=eq."+encodeURIComponent(id)); },
  meuRegistro:async function(){ var l=await apiBanco("GET","ibf_ex_alunos?select=*"); return l.length?doBanco(l[0]):null; }
};
function cursoParaBanco(c){
  return {nome:c.nome,tipo:c.tipo==="modular"?"modular":"simples",descricao:c.descricao||"",reciclagem_obs:c.reciclagem_obs||"",
    prerequisito_id:c.prerequisito_id||null,exemplo:!!c.exemplo,atualizado_em:new Date().toISOString()};
}
function loja(){ return MODO_EQUIPE?lojaEquipe:lojaLocal; }
async function recarregar(){
  if(MODO_EQUIPE){
    estado.registros=await lojaEquipe.listar();
    estado.cursos=await lojaEquipe.listarCursos();
  }else{
    estado.registros=lojaLocal.listar();
    estado.cursos=lojaLocal.listarCursos();
  }
  desenhar();
}
async function recarregarAluno(){
  if(MODO_EQUIPE){
    estado.aluno=await lojaEquipe.meuRegistro();
    estado.cursos=await lojaEquipe.listarCursos();
  }else{
    var lista=lojaLocal.listar();
    estado.aluno=selecionarProprioRegistro(lista,estado.usuario);
    estado.cursos=lojaLocal.listarCursos();
  }
  desenharAluno();
}
function hashSenhaAluno(matricula,senha){ return sha256("aluno|"+normalizarMatricula(matricula)+"|"+senha); }

/* ----- login: aluno por matrícula, adm por e-mail ----- */
function definirTipoAcesso(tipo){
  estado.tipoAcesso=tipo;
  $("aba-acesso-aluno").classList.toggle("ativa",tipo==="aluno");
  $("aba-acesso-adm").classList.toggle("ativa",tipo==="adm");
  var rotulo=$("rotulo-login-id"), campo=$("login-email");
  if(tipo==="aluno"){
    rotulo.firstChild.textContent="Número da matrícula ";
    campo.type="text"; campo.placeholder="Ex.: IBF-0001";
    $("nota-login").textContent="O aluno vê somente os próprios dados. A senha inicial é entregue pela equipe do IBF.";
    $("btn-login").textContent="Entrar";
  }else{
    rotulo.firstChild.textContent="E-mail da equipe ";
    campo.type="email"; campo.placeholder="equipe@exemplo.com";
    $("nota-login").textContent="Somente pessoas autorizadas da equipe têm acesso de administrador.";
    var conta=localStorage.getItem(CHAVE_CONTA);
    $("btn-login").textContent=(!MODO_EQUIPE&&!conta)?"Criar acesso de teste e entrar":"Entrar";
  }
  $("login-erro").hidden=true;
}
async function autenticarSupabase(email,senha){
  var resp=await fetch(cfg.supabaseUrl.replace(/\/$/,"")+"/auth/v1/token?grant_type=password",{
    method:"POST",headers:{apikey:cfg.supabaseAnonKey,"Content-Type":"application/json"},
    body:JSON.stringify({email:email,password:senha})});
  var dados=await resp.json().catch(function(){ return {}; });
  if(!resp.ok||!dados.access_token) throw new Error("Matrícula/e-mail ou senha não conferem.");
  return dados.access_token;
}
function prepararLogin(){
  var aviso=$("aviso-modo");
  if(!MODO_EQUIPE){
    aviso.hidden=false;
    aviso.textContent="Modo de teste local: os dados ficam só neste aparelho. Não cadastre dados reais aqui.";
    var nota=$("nota-exemplo-login"); nota.hidden=false;
    nota.textContent="Para testar o aluno: entre como equipe, carregue os exemplos em Importar / Exportar, saia e entre como aluno com a matrícula IBF-EX01 e a senha "+SENHA_EXEMPLO+".";
  }
  $("aba-acesso-aluno").addEventListener("click",function(){ definirTipoAcesso("aluno"); });
  $("aba-acesso-adm").addEventListener("click",function(){ definirTipoAcesso("adm"); });
  definirTipoAcesso("aluno");
  $("form-login").addEventListener("submit",async function(ev){
    ev.preventDefault();
    var identificador=$("login-email").value.trim();
    var senha=$("login-senha").value;
    var erro=$("login-erro"); erro.hidden=true;
    try{
      if(estado.tipoAcesso==="aluno"){
        var matricula=normalizarMatricula(identificador);
        if(!matricula) throw new Error("Informe o número da matrícula.");
        if(MODO_EQUIPE){
          estado.token=await autenticarSupabase(emailAluno(matricula),senha);
          estado.usuario=matricula;
          var meu=await lojaEquipe.meuRegistro();
          if(!meu) throw new Error("Seu acesso existe, mas ainda não foi ligado ao seu cadastro. Fale com a equipe do IBF.");
          estado.aluno=meu;
        }else{
          var registro=selecionarProprioRegistro(lojaLocal.listar(),matricula);
          var hash=await hashSenhaAluno(matricula,senha);
          if(!registro||!registro.senha_hash||registro.senha_hash!==hash)
            throw new Error("Matrícula ou senha não conferem. Se ainda não tem senha, peça à equipe do IBF.");
          estado.usuario=matricula; estado.aluno=registro;
        }
        sessionStorage.setItem(CHAVE_SESSAO,JSON.stringify(
          {tipo:"aluno",usuario:matricula,token:estado.token||"",local:!MODO_EQUIPE}));
        await entrarAluno();
      }else{
        var email=identificador.toLowerCase();
        if(MODO_EQUIPE){
          estado.token=await autenticarSupabase(email,senha);
          estado.usuario=email;
          var equipe=await apiBanco("GET","ibf_equipe?select=user_id,nome");
          if(!equipe.length) throw new Error("Sua conta existe, mas ainda não foi autorizada na equipe do IBF. Peça a liberação a quem administra a plataforma.");
        }else{
          var hashAdm=await sha256(email+"|"+senha);
          var salva=localStorage.getItem(CHAVE_CONTA);
          if(!salva){
            localStorage.setItem(CHAVE_CONTA,JSON.stringify({email:email,hash:hashAdm}));
          }else{
            var conta=JSON.parse(salva);
            if(conta.email!==email||conta.hash!==hashAdm) throw new Error("E-mail ou senha não conferem neste aparelho.");
          }
          estado.usuario=email;
        }
        sessionStorage.setItem(CHAVE_SESSAO,JSON.stringify(
          {tipo:"adm",usuario:email,token:estado.token||"",local:!MODO_EQUIPE}));
        await entrar();
      }
    }catch(e){
      erro.textContent=e.message||"Não foi possível entrar."; erro.hidden=false;
    }
  });
  function sair(){ sessionStorage.removeItem(CHAVE_SESSAO); location.reload(); }
  $("btn-sair").addEventListener("click",sair);
  $("btn-sair-aluno").addEventListener("click",sair);
}
async function restaurarSessao(){
  try{
    var s=JSON.parse(sessionStorage.getItem(CHAVE_SESSAO)||"null");
    if(!s) return false;
    if(MODO_EQUIPE){ if(!s.token) return false; estado.token=s.token; }
    else if(!s.local) return false;
    estado.usuario=s.usuario||"";
    if(s.tipo==="aluno") await entrarAluno(); else await entrar();
    return true;
  }catch(e){ sessionStorage.removeItem(CHAVE_SESSAO); return false; }
}
async function entrar(){
  $("tela-login").hidden=true; $("area-aluno").hidden=true; $("app").hidden=false;
  $("usuario-logado").textContent=estado.usuario+" · administrador";
  if(!MODO_EQUIPE){
    var b=$("banner-modo"); b.hidden=false;
    b.textContent="Modo de teste local — dados guardados só neste aparelho. Não cadastre dados reais aqui.";
  }
  await recarregar();
}
async function entrarAluno(){
  $("tela-login").hidden=true; $("app").hidden=true; $("area-aluno").hidden=false;
  if(!MODO_EQUIPE){
    var b=$("banner-modo-aluno"); b.hidden=false;
    b.textContent="Modo de teste local — dados guardados só neste aparelho.";
  }
  await recarregarAluno();
  if(!estado.aluno){
    sessionStorage.removeItem(CHAVE_SESSAO);
    $("area-aluno").hidden=true; $("tela-login").hidden=false;
    var erro=$("login-erro");
    erro.textContent="Cadastro não encontrado para esta matrícula. Fale com a equipe do IBF.";
    erro.hidden=false;
  }
}

/* ----- visão do aluno (a mesma que o adm vê na ficha) ----- */
function htmlVisaoAluno(r,paraAdm){
  var v=visaoAluno(r,estado.cursos);
  var dias=diasEntre(hojeISO(),v.validade);
  var textoValidade=!v.validade?"sem data de emissão cadastrada":
    v.situacao==="vencida"?"venceu em "+formatarData(v.validade):
    dias===0?"vence hoje, "+formatarData(v.validade):
    "vence em "+formatarData(v.validade)+" (faltam "+dias+" dia(s))";
  function linhaFeito(c){
    var reciclagem=c.reciclagem_sem_data
      ? "Reciclagem: falta a data de conclusão no cadastro."
      : c.reciclagem_aberta
        ? "Reciclagem aberta desde "+formatarData(c.reciclagem_abre_em)+
          " (1 ano e 6 meses após "+(c.ultima_reciclagem?"a última reciclagem":"a conclusão")+")."
        : "Reciclagem abre em "+formatarData(c.reciclagem_abre_em)+
          " (1 ano e 6 meses após "+(c.ultima_reciclagem?"a última reciclagem":"a conclusão")+").";
    return '<div class="item-curso"><strong>'+esc(c.nome+(c.modulo?" — "+c.modulo:""))+"</strong> "+
      (c.reciclagem_aberta?'<span class="etiqueta reciclagem">Reciclagem aberta</span>':"")+
      '<div class="miudo">'+(c.data_conclusao?"Concluído em "+formatarData(c.data_conclusao):
        c.ano?"Concluído em "+esc(c.ano):"Ano de conclusão não cadastrado")+
      (c.ultima_reciclagem?" · última reciclagem em "+formatarData(c.ultima_reciclagem):"")+"</div>"+
      '<div class="miudo">'+esc(reciclagem)+(c.reciclagem_so_ano?" Prazo contado do fim do ano de conclusão, pois só o ano está cadastrado.":"")+"</div>"+
      (c.reciclagem_obs&&c.reciclagem_aberta?'<div class="miudo">'+esc(c.reciclagem_obs)+"</div>":"")+
      (paraAdm&&c.reciclagem_aberta
        ? '<div class="acoes-ficha"><button class="btn pequeno primario" data-reciclagem-feita="'+esc(c.nome)+
          '" data-reciclagem-modulo="'+esc(c.modulo||"")+'">Registrar reciclagem feita hoje</button></div>'
        : "")+
      "</div>";
  }
  return '<div class="visao-aluno">'+
    '<section class="cartao-carteirinha"><small>Matrícula '+esc(v.matricula||"—")+"</small>"+
    "<h2>"+esc(r.nome)+"</h2>"+
    '<div class="validade">Carteirinha '+esc(textoValidade)+"</div>"+
    '<p style="margin:.5rem 0 0"><span class="etiqueta '+v.situacao+'">'+rotuloSituacao(v.situacao)+"</span> "+
    (paraAdm?"":"Para renovar, fale com a equipe do IBF.")+"</p></section>"+
    '<section class="secao-cursos"><h2>Cursos que '+(paraAdm?"ele já fez":"você já fez")+"</h2>"+
    (v.feitos.length?v.feitos.map(linhaFeito).join(""):'<p class="nota">Nenhum curso concluído cadastrado ainda.</p>')+
    "</section>"+
    '<section class="secao-cursos"><h2>Reciclagem aberta para atualizar</h2>'+
    '<p class="nota">A reciclagem é a atualização de um curso já feito. Ela abre 1 ano e 6 meses depois da conclusão de cada curso.</p>'+
    (v.reciclagem.length?v.reciclagem.map(linhaFeito).join("")
      :'<p class="nota">Nenhuma reciclagem aberta no momento. Nas datas acima você vê quando cada uma abre.</p>')+
    "</section>"+
    '<section class="secao-cursos"><h2>Cursos que '+(paraAdm?"ele ainda pode fazer":"você ainda pode fazer")+"</h2>"+
    (v.aindaPode.length?v.aindaPode.map(function(c){
      return '<div class="item-curso"><strong>'+esc(c.nome+(c.modulo?" — "+c.modulo:""))+"</strong> "+
        (c.liberado?'<span class="etiqueta em-dia">Liberado</span>'
                   :'<span class="etiqueta fechada">Aguardando conclusão do módulo anterior</span>')+
        (c.descricao?'<div class="miudo">'+esc(c.descricao)+"</div>":"")+
        (c.prerequisito?'<div class="miudo">Pré-requisito: '+esc(c.prerequisito)+
          (c.prerequisito_feito?" (já feito)":" (ainda não feito)")+"</div>":"")+"</div>";
    }).join(""):'<p class="nota">Todos os cursos do catálogo já foram concluídos. Parabéns!</p>')+
    "</section></div>";
}
function desenharAluno(){
  if(!estado.aluno) return;
  $("aluno-logado").textContent=estado.aluno.nome+" · matrícula "+(estado.aluno.numero_carteirinha||"—");
  $("conteudo-aluno").innerHTML=htmlVisaoAluno(estado.aluno,false);
}
function abrirTrocarSenha(){
  abrirModal("Trocar minha senha",
    '<form id="form-trocar-senha">'+
    (MODO_EQUIPE?"":campo("Senha atual","senha-atual","","password","required"))+
    campo("Nova senha","senha-nova","","password",'required minlength="6"')+
    campo("Repita a nova senha","senha-nova2","","password",'required minlength="6"')+
    '<div class="acoes-ficha"><button class="btn primario" type="submit">Salvar nova senha</button>'+
    '<button class="btn" type="button" id="btn-cancelar-senha">Cancelar</button></div></form>');
  $("btn-cancelar-senha").onclick=fecharModal;
  $("form-trocar-senha").addEventListener("submit",async function(ev){
    ev.preventDefault();
    var nova=$("f-senha-nova").value;
    if(nova!==$("f-senha-nova2").value){ toast("A nova senha e a repetição não conferem."); return; }
    try{
      if(MODO_EQUIPE){
        var resp=await fetch(cfg.supabaseUrl.replace(/\/$/,"")+"/auth/v1/user",{
          method:"PUT",headers:{apikey:cfg.supabaseAnonKey,Authorization:"Bearer "+estado.token,
            "Content-Type":"application/json"},
          body:JSON.stringify({password:nova})});
        if(!resp.ok) throw new Error("Não foi possível trocar a senha agora.");
      }else{
        var atual=await hashSenhaAluno(estado.usuario,$("f-senha-atual").value);
        if(!estado.aluno||estado.aluno.senha_hash!==atual) throw new Error("Senha atual não confere.");
        var novo=Object.assign({},estado.aluno,{senha_hash:await hashSenhaAluno(estado.usuario,nova)});
        await lojaLocal.atualizar(novo); estado.aluno=novo;
      }
      fecharModal(); toast("Senha trocada. Use a nova senha na próxima entrada.");
    }catch(e){ toast(e.message); }
  });
}

/* ----- desenho ----- */
function iniciais(nome){ var p=String(nome||"?").replace(/^EXEMPLO\s+/i,"").trim().split(/\s+/);
  return ((p[0]||"?")[0]+(p.length>1?p[p.length-1][0]:"")).toUpperCase(); }
function rotuloSituacao(s){ return {"em-dia":"Em dia","vencendo":"Vencendo","vencida":"Vencida"}[s]; }
function filtrosAtuais(){
  return {busca:$("busca").value,status:$("filtro-status").value,curso:$("filtro-curso").value,
    ano:$("filtro-ano").value,
    somenteVencidosVencendo:estado.aba==="vencidos",
    somenteRevisao:estado.aba==="revisao"};
}
function listaFiltrada(){ return filtrarRegistros(estado.registros,filtrosAtuais()); }
function preencherSelect(id,valores,rotuloTodos){
  var sel=$(id),atual=sel.value;
  sel.innerHTML='<option value="">'+esc(rotuloTodos)+"</option>"+
    valores.map(function(v){ return '<option value="'+esc(v)+'">'+esc(v)+"</option>"; }).join("");
  sel.value=valores.map(String).includes(atual)?atual:"";
}
function desenhar(){
  var c=contagens(estado.registros);
  $("num-total").textContent=c.total; $("num-emdia").textContent=c["em-dia"];
  $("num-vencendo").textContent=c.vencendo; $("num-vencida").textContent=c.vencida;
  $("num-revisao").textContent=c.revisao;
  preencherSelect("filtro-curso",
    Array.from(new Set(estado.cursos.map(function(c){ return c.nome; })
      .concat(estado.registros.flatMap(function(r){ return cursosFeitosDe(r,estado.cursos).map(function(c){return c.nome;}); }))
      .filter(Boolean))).sort(),"Todos os cursos");
  preencherSelect("filtro-ano",
    Array.from(new Set(estado.registros.map(function(r){ return r.ano_conclusao; }).filter(Boolean))).sort().reverse(),"Todos os anos");
  var lista=listaFiltrada();
  var titulos={lista:"ex-aluno(s) na lista",vencidos:"carteirinha(s) vencida(s) ou vencendo",
    revisao:"pessoa(s) com revisão de dados pendente"};
  $("resumo-lista").textContent=lista.length+" "+(titulos[estado.aba]||"")+
    (estado.registros.some(function(r){ return r.exemplo; })?" · inclui exemplos marcados":"");
  $("lista-vazia").hidden=lista.length>0;
  $("corpo-tabela").innerHTML=lista.map(function(r){
    var s=situacaoDe(r), v=validadeDe(r), dias=diasEntre(hojeISO(),v);
    var detalheValidade=!v?"sem data de emissão":
      s==="vencida"?"venceu há "+Math.abs(dias)+" dia(s)":
      dias===0?"vence hoje":"faltam "+dias+" dia(s)";
    return "<tr>"+
      '<td><div class="pessoa"><span class="avatar">'+(r.foto?'<img src="'+esc(r.foto)+'" alt="">':esc(iniciais(r.nome)))+"</span>"+
        "<span><strong>"+esc(r.nome)+"</strong>"+
        (r.exemplo?' <span class="etiqueta exemplo">EXEMPLO</span>':"")+
        '<small class="miudo" style="display:block">'+esc(r.telefone||"sem telefone")+
        (r.email?" · "+esc(r.email):"")+"</small></span></div></td>"+
      "<td>"+esc(cursosFeitosDe(r,estado.cursos).map(function(c){return c.nome;}).join(", ")||"—")+
        (visaoAluno(r,estado.cursos).reciclagem.length
          ?'<br><span class="etiqueta reciclagem" style="margin-top:.3rem">Reciclagem aberta</span>':"")+"</td>"+
      "<td>"+esc(r.numero_carteirinha||"—")+"</td>"+
      "<td>"+formatarData(v)+'<br><small class="miudo">'+esc(detalheValidade)+"</small></td>"+
      '<td><span class="etiqueta '+s+'">'+rotuloSituacao(s)+"</span>"+
        (revisaoPendente(r)?'<br><span class="etiqueta revisao" style="margin-top:.3rem">Revisão pendente</span>':"")+"</td>"+
      "<td>"+formatarData(r.ultima_atualizacao)+"</td>"+
      '<td><div class="acoes">'+
        '<button class="btn pequeno" data-acao="ficha" data-id="'+esc(r.id)+'">Ficha</button>'+
        (s!=="em-dia"?'<button class="btn pequeno whats" data-acao="whats-renovacao" data-id="'+esc(r.id)+'">WhatsApp</button>':"")+
        (estado.aba==="revisao"?'<button class="btn pequeno whats" data-acao="whats-revisao" data-id="'+esc(r.id)+'">WhatsApp</button>'+
          '<button class="btn pequeno" data-acao="revisao-feita" data-id="'+esc(r.id)+'">Revisão feita</button>':"")+
        '<button class="btn pequeno" data-acao="renovar" data-id="'+esc(r.id)+'">Renovar</button>'+
      "</div></td></tr>";
  }).join("");
}
function trocarAba(aba){
  estado.aba=aba;
  document.querySelectorAll(".aba").forEach(function(b){ b.classList.toggle("ativa",b.dataset.aba===aba); });
  $("area-lista").hidden=aba==="importar"||aba==="cursos";
  $("area-importar").hidden=aba!=="importar";
  $("area-cursos").hidden=aba!=="cursos";
  desenhar();
  if(aba==="cursos") desenharCursos();
}
function porId(id){ return estado.registros.find(function(r){ return String(r.id)===String(id); }); }


function nomePreRequisito(c){
  if(c.prerequisito_id){
    var pre=estado.cursos.find(function(x){ return String(x.id)===String(c.prerequisito_id); });
    if(pre) return pre.nome;
  }
  return c.prerequisito_nome||"";
}
function desenharCursos(){
  $("cursos-vazios").hidden=estado.cursos.length>0;
  $("lista-cursos").innerHTML=estado.cursos.slice()
    .sort(function(a,b){ return a.nome.localeCompare(b.nome); })
    .map(function(c){
      var fizeram=estado.registros.filter(function(r){
        return cursosFeitosDe(r,estado.cursos).some(function(f){ return normalizarTexto(f.nome)===normalizarTexto(c.nome); });
      });
      var abertas=fizeram.filter(function(r){
        return visaoAluno(r,estado.cursos).reciclagem.some(function(f){ return normalizarTexto(f.nome)===normalizarTexto(c.nome); });
      });
      var pre=nomePreRequisito(c);
      return '<article class="curso-card"><h3>'+esc(c.nome)+"</h3>"+
        '<p class="miudo">'+(c.tipo==="modular"
          ?"Curso de módulos: FUNDAMENTAL, depois INTERMEDIÁRIO, depois AVANÇADO. O módulo seguinte libera logo após concluir o anterior."
          :"Curso simples.")+"</p>"+
        (c.exemplo?'<span class="etiqueta exemplo">EXEMPLO</span> ':"")+
        (c.descricao?"<p>"+esc(c.descricao)+"</p>":"")+
        (pre?'<p class="miudo">Pré-requisito: '+esc(pre)+"</p>":"")+
        (c.reciclagem_obs?'<p class="miudo">Reciclagem: '+esc(c.reciclagem_obs)+"</p>":"")+
        '<p class="miudo">'+fizeram.length+" ex-aluno(s) já fizeram · "+
        abertas.length+" com reciclagem aberta agora (1 ano e 6 meses após a conclusão)</p>"+
        '<div class="acoes-ficha"><button class="btn pequeno" data-curso-editar="'+esc(c.id)+'">Editar</button>'+
        '<button class="btn pequeno perigo-suave" data-curso-excluir="'+esc(c.id)+'">Excluir</button></div></article>';
    }).join("");
}
function abrirFormularioCurso(c){
  var novo=!c;
  c=c||{nome:"",tipo:"simples",descricao:"",reciclagem_obs:"",prerequisito_id:"",exemplo:false};
  var opcoes='<option value="">Sem pré-requisito</option>'+estado.cursos
    .filter(function(x){ return String(x.id)!==String(c.id||""); })
    .map(function(x){
      return '<option value="'+esc(x.id)+'"'+(String(x.id)===String(c.prerequisito_id)?" selected":"")+">"+esc(x.nome)+"</option>";
    }).join("");
  abrirModal(novo?"Novo curso":"Editar curso",
    '<form id="form-curso">'+
    campo("Nome do curso *","curso-nome",c.nome,"text","required")+
    '<label>Tipo do curso<select id="f-curso-tipo">'+
    '<option value="simples"'+(c.tipo!=="modular"?" selected":"")+'>Simples</option>'+
    '<option value="modular"'+(c.tipo==="modular"?" selected":"")+'>De módulos: FUNDAMENTAL, INTERMEDIÁRIO, AVANÇADO</option>'+
    "</select></label>"+
    '<label>Descrição curta<textarea id="f-curso-descricao" rows="2">'+esc(c.descricao||"")+"</textarea></label>"+
    '<label>Pré-requisito (opcional)<select id="f-curso-pre">'+opcoes+"</select></label>"+
    campo("Observação da reciclagem (opcional)","curso-obs",c.reciclagem_obs,"text",
      'placeholder="Ex.: procure a equipe para se inscrever"')+
    '<p class="nota">A reciclagem abre sozinha para cada aluno 1 ano e 6 meses depois que ele conclui este curso. Não precisa abrir manualmente.</p>'+
    '<div class="acoes-ficha"><button class="btn primario" type="submit">Salvar curso</button>'+
    '<button class="btn" type="button" id="btn-cancelar-curso">Cancelar</button></div></form>');
  $("btn-cancelar-curso").onclick=fecharModal;
  $("form-curso").addEventListener("submit",async function(ev){
    ev.preventDefault();
    var nome=$("f-curso-nome").value.trim();
    if(estado.cursos.some(function(x){
      return normalizarTexto(x.nome)===normalizarTexto(nome)&&String(x.id)!==String(c.id||"");
    })){ toast("Já existe um curso com esse nome no catálogo."); return; }
    var dados=Object.assign({},c,{nome:nome,tipo:$("f-curso-tipo").value,
      descricao:$("f-curso-descricao").value.trim(),
      reciclagem_obs:$("f-curso-obs").value.trim(),
      prerequisito_id:$("f-curso-pre").value||"",prerequisito_nome:""});
    try{
      if(novo) await loja().inserirCurso(dados); else await loja().atualizarCurso(dados);
      fecharModal(); await recarregar(); trocarAba("cursos");
      toast(novo?"Curso cadastrado.":"Curso atualizado.");
    }catch(e){ toast(e.message); }
  });
}
function confirmarExclusaoCurso(c){
  abrirModal("Excluir curso",
    "<p>Excluir <strong>"+esc(c.nome)+"</strong> do catálogo?</p>"+
    '<p class="nota">Quem já fez continua com o curso no histórico da ficha. O curso só sai do catálogo e da lista do que ainda pode fazer.</p>'+
    '<div class="acoes-ficha"><button class="btn perigo" id="btn-confirmar-exclusao-curso">Excluir</button>'+
    '<button class="btn" id="btn-cancelar-exclusao-curso">Cancelar</button></div>');
  $("btn-cancelar-exclusao-curso").onclick=fecharModal;
  $("btn-confirmar-exclusao-curso").onclick=async function(){
    try{ await loja().excluirCurso(c.id); fecharModal(); await recarregar(); trocarAba("cursos");
      toast("Curso excluído do catálogo."); }catch(e){ toast(e.message); }
  };
}
async function definirSenhaAlunoBanco(r,senha){
  /* Produção: quem cria/redefine a conta do aluno é a função protegida
     ibf-criar-acesso-aluno no Supabase (ver PUBLICACAO.md). A senha nunca
     fica guardada na plataforma; o Supabase guarda só o hash dela. */
  var resp=await fetch(cfg.supabaseUrl.replace(/\/$/,"")+"/functions/v1/ibf-criar-acesso-aluno",{
    method:"POST",headers:{apikey:cfg.supabaseAnonKey,Authorization:"Bearer "+estado.token,
      "Content-Type":"application/json"},
    body:JSON.stringify({aluno_id:r.id,senha:senha})});
  var dados=await resp.json().catch(function(){ return {}; });
  if(!resp.ok) throw new Error(dados.erro||
    "Não foi possível definir a senha do aluno. Confira se a função ibf-criar-acesso-aluno já foi instalada no Supabase (ver passo a passo).");
  return dados;
}
function abrirDefinirSenha(r){
  if(!r.numero_carteirinha){ toast("Cadastre primeiro o número da matrícula deste aluno."); return; }
  abrirModal("Senha do aluno — "+r.nome,
    '<p class="nota">O aluno entra com a matrícula <strong>'+esc(r.numero_carteirinha)+
    "</strong> e esta senha. Entregue a senha a ele por um canal seguro. Ela não fica visível depois de salva.</p>"+
    '<form id="form-senha-aluno">'+
    campo("Senha inicial ou nova senha","senha-aluno","","text",'required minlength="6" autocomplete="new-password"')+
    '<div class="acoes-ficha"><button class="btn" type="button" id="btn-gerar-senha">Gerar senha provisória</button>'+
    '<button class="btn primario" type="submit">Salvar senha</button>'+
    '<button class="btn" type="button" id="btn-cancelar-senha-aluno">Cancelar</button></div></form>');
  $("btn-gerar-senha").onclick=function(){ $("f-senha-aluno").value=gerarSenhaProvisoria(); };
  $("btn-cancelar-senha-aluno").onclick=function(){ abrirFicha(r); };
  $("form-senha-aluno").addEventListener("submit",async function(ev){
    ev.preventDefault();
    var senha=$("f-senha-aluno").value;
    try{
      if(MODO_EQUIPE){
        await definirSenhaAlunoBanco(r,senha);
      }else{
        var novo=Object.assign({},r,{senha_hash:await hashSenhaAluno(r.numero_carteirinha,senha)});
        await lojaLocal.atualizar(novo);
      }
      await recarregar(); abrirFicha(porId(r.id)||r);
      toast("Senha do aluno salva. Entregue a ele: matrícula "+r.numero_carteirinha+".");
    }catch(e){ toast(e.message); }
  });
}

/* ----- modal ----- */
function abrirModal(titulo,html){ $("modal-titulo").textContent=titulo; $("modal-corpo").innerHTML=html; $("modal").hidden=false; }
function fecharModal(){ $("modal").hidden=true; $("modal-corpo").innerHTML=""; }
function campo(rotulo,id,valor,tipo,extra){
  return "<label>"+esc(rotulo)+'<input id="f-'+id+'" type="'+(tipo||"text")+'" value="'+esc(valor||"")+'" '+(extra||"")+"></label>";
}
function abrirFormulario(r){
  var novo=!r;
  r=r||{nome:"",cpf:"",telefone:"",email:"",endereco:"",curso:"",ano_conclusao:"",data_conclusao:"",
    numero_carteirinha:"",data_emissao:hojeISO(),ultima_atualizacao:hojeISO(),foto:"",observacoes:"",
    cursos_concluidos:[]};
  var feitosAtuais={};
  cursosFeitosDe(r,estado.cursos).forEach(function(c){ feitosAtuais[normalizarTexto(c.nome)]=c; });
  var checksCursos=estado.cursos.length
    ? estado.cursos.slice().sort(function(a,b){return a.nome.localeCompare(b.nome);}).map(function(c){
        var linhas=(c.tipo==="modular"?MODULOS:[""]).map(function(modulo){
          var feito=cursosFeitosDe(r,estado.cursos).find(function(f){
            return normalizarTexto(f.nome)===normalizarTexto(c.nome)&&(f.modulo||"")===modulo; });
          var chave=c.id+"|"+modulo;
          return '<label class="check-curso"><input type="checkbox" data-curso-feito="'+esc(chave)+
            '" data-curso-id="'+esc(c.id)+'" data-curso-nome="'+esc(c.nome)+
            '" data-curso-modulo="'+esc(modulo)+'"'+(feito?" checked":"")+"><span>"+
            esc(c.nome+(modulo?" — "+modulo:""))+"</span>"+
            '<input class="ano-curso" type="date" data-curso-data="'+esc(chave)+
            '" value="'+esc(feito?feito.data_conclusao:"")+
            '" aria-label="Data de conclusão de '+esc(c.nome+" "+modulo)+'"></label>';
        }).join("");
        return linhas;
      }).join("")
    : '<p class="nota">Catálogo de cursos vazio. Cadastre os cursos na aba “Cursos e reciclagem” para marcar aqui os que ele já fez.</p>';
  abrirModal(novo?"Novo ex-aluno":"Editar cadastro",
    '<form id="form-cadastro"><div class="form-grade">'+
    '<div class="inteiro">'+campo("Nome completo *","nome",r.nome,"text","required")+"</div>"+
    campo("CPF","cpf",r.cpf,"text",'inputmode="numeric" placeholder="000.000.000-00"')+
    campo("Telefone / WhatsApp","telefone",r.telefone,"tel",'placeholder="(31) 90000-0000"')+
    campo("E-mail","email",r.email,"email")+
    campo("Curso principal concluído","curso",r.curso)+
    campo("Data de conclusão do curso principal","data_conclusao",r.data_conclusao,"date")+
    campo("Número da matrícula (carteirinha)","numero_carteirinha",r.numero_carteirinha)+
    campo("Data de emissão da carteirinha","data_emissao",r.data_emissao,"date")+
    campo("Última atualização de dados","ultima_atualizacao",r.ultima_atualizacao,"date")+
    '<div class="inteiro">'+campo("Endereço","endereco",r.endereco)+"</div>"+
    '<label class="inteiro">Foto (opcional)<input id="f-foto-arquivo" type="file" accept="image/*"></label>'+
    '<label class="inteiro">Observações<textarea id="f-observacoes" rows="3">'+esc(r.observacoes||"")+"</textarea></label>"+
    "</div>"+
    '<h3 style="color:var(--azul)">Cursos já feitos</h3>'+
    '<p class="nota">Marque os cursos concluídos e a data de conclusão de cada um. A reciclagem de cada curso abre 1 ano e 6 meses depois dessa data.</p>'+
    checksCursos+
    (novo?campo("Senha inicial do aluno (opcional, ele entra com a matrícula)","senha-inicial","","text",
      'autocomplete="new-password" placeholder="Deixe em branco para definir depois na ficha"'):"")+
    '<p class="nota">A validade é de 1 ano a partir da emissão ou da última renovação. '+
    (novo?"":"Validade atual: <strong>"+formatarData(validadeDe(r))+"</strong> ("+rotuloSituacao(situacaoDe(r))+").")+"</p>"+
    '<div class="acoes-ficha"><button class="btn primario" type="submit">Salvar</button>'+
    '<button class="btn" type="button" id="btn-cancelar-form">Cancelar</button></div></form>');
  $("btn-cancelar-form").onclick=fecharModal;
  var fotoNova=r.foto||"";
  $("f-foto-arquivo").addEventListener("change",function(ev){
    var arq=ev.target.files[0]; if(!arq) return;
    var img=new Image();
    img.onload=function(){
      var escala=Math.min(1,400/Math.max(img.width,img.height));
      var tela=document.createElement("canvas");
      tela.width=Math.round(img.width*escala); tela.height=Math.round(img.height*escala);
      tela.getContext("2d").drawImage(img,0,0,tela.width,tela.height);
      fotoNova=tela.toDataURL("image/jpeg",0.82);
      toast("Foto pronta para salvar.");
    };
    img.src=URL.createObjectURL(arq);
  });
  $("form-cadastro").addEventListener("submit",async function(ev){
    ev.preventDefault();
    function val(id){ return $("f-"+id).value.trim(); }
    var concluidos=[];
    document.querySelectorAll("[data-curso-feito]").forEach(function(check){
      if(!check.checked) return;
      var data=document.querySelector('[data-curso-data="'+check.dataset.cursoFeito+'"]').value;
      var anterior=(r.cursos_concluidos||[]).find(function(c){
        return normalizarTexto(c.nome)===normalizarTexto(check.dataset.cursoNome)&&
          (c.modulo||"")===check.dataset.cursoModulo; });
      concluidos.push({curso_id:check.dataset.cursoId,nome:check.dataset.cursoNome,
        modulo:check.dataset.cursoModulo,
        data_conclusao:data,ano:data?parseInt(data.slice(0,4),10):(anterior?anterior.ano:null),
        ultima_reciclagem:anterior?(anterior.ultima_reciclagem||""):"",
        historico_reciclagem:anterior?(anterior.historico_reciclagem||[]):[]});
    });
    /* cursos feitos fora do catálogo continuam guardados */
    (r.cursos_concluidos||[]).forEach(function(c){
      var noCatalogo=estado.cursos.some(function(x){ return normalizarTexto(x.nome)===normalizarTexto(c.nome); });
      if(!noCatalogo) concluidos.push(c);
    });
    var dados=Object.assign({},r,{
      nome:val("nome"),cpf:val("cpf"),telefone:val("telefone"),email:val("email"),
      endereco:val("endereco"),curso:val("curso"),data_conclusao:val("data_conclusao"),
      ano_conclusao:val("data_conclusao")?parseInt(val("data_conclusao").slice(0,4),10):(r.ano_conclusao||null),
      numero_carteirinha:normalizarMatricula(val("numero_carteirinha")),
      data_emissao:val("data_emissao"),
      ultima_atualizacao:val("ultima_atualizacao")||hojeISO(),
      observacoes:$("f-observacoes").value.trim(),foto:fotoNova,
      exemplo:!!r.exemplo,historico:r.historico||[],ultima_renovacao:r.ultima_renovacao||"",
      cursos_concluidos:concluidos});
    if(dados.curso && !concluidos.some(function(c){return normalizarTexto(c.nome)===normalizarTexto(dados.curso);})){
      dados.cursos_concluidos=concluidos.concat([{curso_id:"",nome:dados.curso,
        data_conclusao:dados.data_conclusao,ano:dados.ano_conclusao,
        ultima_reciclagem:"",historico_reciclagem:[]}]);
    }
    if(!dados.nome){ toast("Informe o nome completo."); return; }
    if(matriculaDuplicada(estado.registros,dados.numero_carteirinha,r.id)){
      toast("Essa matrícula já está cadastrada para outra pessoa."); return;
    }
    var senhaInicial=novo&&$("f-senha-inicial")?$("f-senha-inicial").value:"";
    try{
      var salvo;
      if(novo){
        if(senhaInicial&&!MODO_EQUIPE)
          dados.senha_hash=await hashSenhaAluno(dados.numero_carteirinha,senhaInicial);
        salvo=await loja().inserir(dados);
        if(senhaInicial&&MODO_EQUIPE) await definirSenhaAlunoBanco(salvo,senhaInicial);
      }else{
        salvo=await loja().atualizar(dados);
      }
      fecharModal(); await recarregar();
      toast(novo?"Ex-aluno cadastrado.":"Cadastro atualizado.");
    }catch(e){ toast(e.message); }
  });
}
function linhaDado(rotulo,valor){ return "<div><small>"+esc(rotulo)+"</small><span>"+esc(valor||"—")+"</span></div>"; }
function abrirFicha(r){
  var s=situacaoDe(r);
  var hist=(r.historico||[]).slice().reverse();
  abrirModal("Ficha do ex-aluno",
    '<div class="ficha-cabeca"><span class="avatar">'+(r.foto?'<img src="'+esc(r.foto)+'" alt="">':esc(iniciais(r.nome)))+"</span>"+
    "<div><strong style='font-size:1.2rem'>"+esc(r.nome)+"</strong> "+
    (r.exemplo?'<span class="etiqueta exemplo">EXEMPLO</span> ':"")+
    '<span class="etiqueta '+s+'">'+rotuloSituacao(s)+"</span>"+
    (revisaoPendente(r)?' <span class="etiqueta revisao">Revisão pendente</span>':"")+
    '<div class="miudo">Matrícula '+esc(r.numero_carteirinha||"—")+" · validade "+formatarData(validadeDe(r))+"</div></div></div>"+
    '<div class="dados">'+
    linhaDado("CPF",r.cpf)+linhaDado("Telefone / WhatsApp",r.telefone)+
    linhaDado("E-mail",r.email)+linhaDado("Endereço",r.endereco)+
    linhaDado("Curso principal",r.curso)+linhaDado("Conclusão do curso principal",
      r.data_conclusao?formatarData(r.data_conclusao):r.ano_conclusao)+
    linhaDado("Data de emissão",formatarData(r.data_emissao))+
    linhaDado("Última renovação",r.ultima_renovacao?formatarData(r.ultima_renovacao):"nenhuma")+
    linhaDado("Validade da carteirinha",formatarData(validadeDe(r)))+
    linhaDado("Última atualização de dados",formatarData(r.ultima_atualizacao))+
    "</div>"+
    (r.observacoes?'<p><strong>Observações:</strong> '+esc(r.observacoes)+"</p>":"")+
    '<h3 style="color:var(--azul)">O que o aluno vê na área dele</h3>'+htmlVisaoAluno(r,true)+
    '<div class="historico"><strong>Histórico de renovações</strong>'+
    (hist.length?"<ul>"+hist.map(function(h){
      return "<li>Renovada em "+formatarData(h.data)+" · validade anterior "+formatarData(h.validade_anterior)+
        " · nova validade "+formatarData(h.nova_validade)+"</li>"; }).join("")+"</ul>"
      :'<p class="nota">Nenhuma renovação registrada ainda.</p>')+"</div>"+
    '<div class="acoes-ficha">'+
    '<button class="btn primario" id="ficha-renovar">Renovar por mais 1 ano</button>'+
    '<button class="btn whats" id="ficha-whats">WhatsApp de renovação</button>'+
    '<button class="btn" id="ficha-revisao">Registrar revisão de dados</button>'+
    '<button class="btn" id="ficha-senha">Definir / redefinir senha do aluno</button>'+
    '<button class="btn" id="ficha-editar">Editar</button>'+
    '<button class="btn perigo-suave" id="ficha-excluir">Excluir</button></div>');
  $("ficha-renovar").onclick=function(){ confirmarRenovacao(r); };
  $("ficha-whats").onclick=function(){ abrirWhatsApp(r,mensagemRenovacao(r),"Mensagem de renovação"); };
  $("ficha-revisao").onclick=function(){ registrarRevisao(r); };
  $("ficha-editar").onclick=function(){ abrirFormulario(r); };
  $("ficha-senha").onclick=function(){ abrirDefinirSenha(r); };
  document.querySelectorAll("[data-reciclagem-feita]").forEach(function(btn){
    btn.onclick=async function(){
      try{
        var novo=registrarReciclagem(r,btn.dataset.reciclagemFeita,hojeISO(),btn.dataset.reciclagemModulo||"");
        await loja().atualizar(novo); await recarregar();
        abrirFicha(porId(r.id)||novo);
        toast("Reciclagem de "+btn.dataset.reciclagemFeita+" registrada hoje. A próxima abre em 1 ano e 6 meses.");
      }catch(e){ toast(e.message); }
    };
  });
  $("ficha-excluir").onclick=function(){ confirmarExclusao(r); };
}
function abrirWhatsApp(r,mensagem,titulo){
  if(!linkWhatsApp(r.telefone,mensagem)){ toast("Telefone inválido ou não cadastrado para "+r.nome+"."); return; }
  abrirModal(titulo+" — "+r.nome,
    '<p class="nota">Confira e ajuste o texto se quiser. Ao tocar no botão, o WhatsApp abre com a mensagem pronta para '+esc(r.telefone)+'.</p>'+
    '<textarea class="mensagem" id="texto-whats">'+esc(mensagem)+"</textarea>"+
    '<div class="acoes-ficha"><button class="btn whats" id="btn-abrir-whats">Abrir no WhatsApp</button>'+
    '<button class="btn" id="btn-voltar-ficha">Voltar</button></div>');
  $("btn-abrir-whats").onclick=function(){
    window.open(linkWhatsApp(r.telefone,$("texto-whats").value),"_blank");
  };
  $("btn-voltar-ficha").onclick=function(){ abrirFicha(r); };
}
function confirmarRenovacao(r){
  abrirModal("Renovar carteirinha",
    "<p>Renovar a carteirinha de <strong>"+esc(r.nome)+"</strong> por mais 1 ano?</p>"+
    '<p class="nota">Validade atual: '+formatarData(validadeDe(r))+" · nova validade: <strong>"+
    formatarData(somarAnos(hojeISO(),1))+"</strong>. A renovação entra no histórico e a revisão de dados é considerada feita hoje.</p>"+
    '<div class="acoes-ficha"><button class="btn primario" id="btn-confirmar-renovacao">Confirmar renovação</button>'+
    '<button class="btn" id="btn-cancelar-renovacao">Cancelar</button></div>');
  $("btn-cancelar-renovacao").onclick=function(){ abrirFicha(r); };
  $("btn-confirmar-renovacao").onclick=async function(){
    try{ var novo=renovarRegistro(r); await loja().atualizar(novo);
      await recarregar(); abrirFicha(porId(r.id)||novo);
      toast("Carteirinha renovada até "+formatarData(validadeDe(novo))+".");
    }catch(e){ toast(e.message); }
  };
}
async function registrarRevisao(r){
  try{
    var novo=Object.assign({},r,{ultima_atualizacao:hojeISO()});
    await loja().atualizar(novo); await recarregar();
    toast("Revisão registrada. Próxima revisão em 6 meses.");
    if(!$("modal").hidden) abrirFicha(porId(r.id)||novo);
  }catch(e){ toast(e.message); }
}
function confirmarExclusao(r){
  abrirModal("Excluir cadastro",
    "<p>Excluir o cadastro de <strong>"+esc(r.nome)+"</strong>?</p>"+
    '<p class="nota">Essa ação apaga a ficha e o histórico de renovações e não pode ser desfeita.</p>'+
    '<div class="acoes-ficha"><button class="btn perigo" id="btn-confirmar-exclusao">Excluir</button>'+
    '<button class="btn" id="btn-cancelar-exclusao">Cancelar</button></div>');
  $("btn-cancelar-exclusao").onclick=function(){ abrirFicha(r); };
  $("btn-confirmar-exclusao").onclick=async function(){
    try{ await loja().excluir(r.id); fecharModal(); await recarregar(); toast("Cadastro excluído."); }
    catch(e){ toast(e.message); }
  };
}

/* ----- importar, exportar, exemplos ----- */
function baixar(nomeArquivo,conteudo,tipo){
  var blob=new Blob([conteudo],{type:(tipo||"text/csv")+";charset=utf-8"});
  var a=document.createElement("a");
  a.href=URL.createObjectURL(blob); a.download=nomeArquivo; a.click();
  setTimeout(function(){ URL.revokeObjectURL(a.href); },2000);
}
async function carregarExemplos(){
  if(estado.registros.some(function(r){ return r.exemplo; })){
    toast("Os exemplos já estão carregados."); return;
  }
  try{
    var cursosSalvos={};
    var listaCursos=cursosExemplo();
    for(var i=0;i<listaCursos.length;i++){
      var existente=estado.cursos.find(function(c){
        return normalizarTexto(c.nome)===normalizarTexto(listaCursos[i].nome); });
      if(existente){ cursosSalvos[listaCursos[i].nome]=existente; continue; }
      var curso=Object.assign({},listaCursos[i]);
      var preNome=curso.prerequisito_nome||"";
      delete curso.prerequisito_nome;
      curso.prerequisito_id="";
      var salvoCurso=await loja().inserirCurso(curso);
      cursosSalvos[salvoCurso.nome]=salvoCurso;
      if(preNome) salvoCurso._preNome=preNome;
    }
    /* liga pré-requisitos dos cursos de exemplo */
    for(var nomeCurso in cursosSalvos){
      var cc=cursosSalvos[nomeCurso];
      if(cc._preNome&&cursosSalvos[cc._preNome]){
        cc.prerequisito_id=cursosSalvos[cc._preNome].id;
        delete cc._preNome;
        await loja().atualizarCurso(cc);
      }
    }
    for(var j=0,lista=registrosExemplo();j<lista.length;j++){
      var aluno=lista[j];
      aluno.cursos_concluidos=aluno.cursos_concluidos.map(function(c){
        var cat=cursosSalvos[c.nome];
        return Object.assign({},c,{curso_id:cat?cat.id:""});
      });
      if(!MODO_EQUIPE)
        aluno.senha_hash=await hashSenhaAluno(aluno.numero_carteirinha,SENHA_EXEMPLO);
      await loja().inserir(aluno);
    }
    await recarregar(); trocarAba("lista");
    toast("Exemplos carregados. Para testar o aluno, saia e entre com a matrícula IBF-EX01 e a senha "+SENHA_EXEMPLO+".");
  }catch(e){ toast(e.message); }
}
async function removerExemplos(){
  var exemplos=estado.registros.filter(function(r){ return r.exemplo; });
  var cursosEx=estado.cursos.filter(function(c){ return c.exemplo; });
  if(!exemplos.length&&!cursosEx.length){ toast("Não há exemplos para remover."); return; }
  try{
    for(var i=0;i<exemplos.length;i++) await loja().excluir(exemplos[i].id);
    for(var j=0;j<cursosEx.length;j++) await loja().excluirCurso(cursosEx[j].id);
    await recarregar();
    toast(exemplos.length+" exemplo(s) e "+cursosEx.length+" curso(s) de exemplo removido(s). Cadastros reais intactos.");
  }catch(e){ toast(e.message); }
}
function ligarEventos(){
  document.querySelectorAll(".aba").forEach(function(b){
    b.addEventListener("click",function(){ trocarAba(b.dataset.aba); });
  });
  document.querySelectorAll("[data-filtro-status]").forEach(function(card){
    card.addEventListener("click",function(){
      trocarAba("lista"); $("filtro-status").value=card.dataset.filtroStatus; desenhar();
    });
  });
  $("card-revisao").addEventListener("click",function(){ trocarAba("revisao"); });
  ["busca","filtro-status","filtro-curso","filtro-ano"].forEach(function(id){
    $(id).addEventListener("input",desenhar); $(id).addEventListener("change",desenhar);
  });
  $("btn-novo").addEventListener("click",function(){ abrirFormulario(null); });
  $("btn-novo-curso").addEventListener("click",function(){ abrirFormularioCurso(null); });
  $("btn-trocar-senha").addEventListener("click",abrirTrocarSenha);
  $("lista-cursos").addEventListener("click",function(ev){
    var editar=ev.target.closest("[data-curso-editar]");
    var excluir=ev.target.closest("[data-curso-excluir]");
    if(editar){
      var c1=estado.cursos.find(function(x){ return String(x.id)===editar.dataset.cursoEditar; });
      if(c1) abrirFormularioCurso(c1);
    }else if(excluir){
      var c2=estado.cursos.find(function(x){ return String(x.id)===excluir.dataset.cursoExcluir; });
      if(c2) confirmarExclusaoCurso(c2);
    }
  });
  $("modal-fechar").addEventListener("click",fecharModal);
  $("modal").addEventListener("click",function(ev){ if(ev.target===this) fecharModal(); });
  document.addEventListener("keydown",function(ev){ if(ev.key==="Escape") fecharModal(); });
  $("corpo-tabela").addEventListener("click",function(ev){
    var btn=ev.target.closest("[data-acao]"); if(!btn) return;
    var r=porId(btn.dataset.id); if(!r) return;
    if(btn.dataset.acao==="ficha") abrirFicha(r);
    else if(btn.dataset.acao==="renovar") confirmarRenovacao(r);
    else if(btn.dataset.acao==="whats-renovacao") abrirWhatsApp(r,mensagemRenovacao(r),"Mensagem de renovação");
    else if(btn.dataset.acao==="whats-revisao") abrirWhatsApp(r,mensagemRevisao(r),"Mensagem de revisão de dados");
    else if(btn.dataset.acao==="revisao-feita") registrarRevisao(r);
  });
  $("btn-modelo").addEventListener("click",function(){ baixar("modelo-ex-alunos-ibf.csv",modeloCSV()); });
  $("btn-exportar").addEventListener("click",function(){
    baixar("ex-alunos-ibf-"+hojeISO()+".csv",gerarCSV(listaFiltrada()));
    toast("Lista exportada em CSV.");
  });
  $("btn-carregar-exemplos").addEventListener("click",carregarExemplos);
  $("btn-remover-exemplos").addEventListener("click",removerExemplos);
  $("btn-exemplos").addEventListener("click",function(){ trocarAba("importar"); });
  $("arquivo-csv").addEventListener("change",async function(ev){
    var arq=ev.target.files[0]; if(!arq) return;
    var texto=await arq.text();
    var resultado=analisarCSV(texto);
    if(resultado.erro){ $("resultado-importacao").textContent=resultado.erro; return; }
    var importados=0;
    try{
      for(var i=0;i<resultado.registros.length;i++){
        var reg=resultado.registros[i];
        reg.cursos_concluidos=(reg.cursos_concluidos||[]).map(function(c){
          var cat=estado.cursos.find(function(x){ return normalizarTexto(x.nome)===normalizarTexto(c.nome); });
          return Object.assign({},c,{curso_id:cat?cat.id:""});
        });
        await loja().inserir(reg); importados++;
      }
      await recarregar();
      $("resultado-importacao").textContent=importados+" ex-aluno(s) importado(s)"+
        (resultado.ignoradas?", "+resultado.ignoradas+" linha(s) ignorada(s) por falta de nome":"")+".";
      toast("Importação concluída: "+importados+" cadastro(s).");
    }catch(e){
      $("resultado-importacao").textContent="Importados "+importados+" antes do erro: "+e.message;
    }
    ev.target.value="";
  });
}
prepararLogin();
ligarEventos();
restaurarSessao();
})();
}
