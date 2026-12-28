"use strict";
/* Plataforma de Ex-Alunos do IBF
   Dois modos:
   - Teste local (config.js vazio): login criado neste aparelho, dados no
     navegador. Para testar sem risco; não cadastrar dados reais.
   - Equipe (config.js preenchido): login Supabase Auth e tabelas
     ibf_equipe / ibf_ex_alunos protegidas por RLS. Só contas autorizadas
     em ibf_equipe veem os dados. */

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
    if(f.curso && r.curso!==f.curso) return false;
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
var COLUNAS_CSV=["nome","cpf","telefone","email","endereco","curso","ano_conclusao","numero_carteirinha","data_emissao","ultima_atualizacao","observacoes"];
function gerarCSV(lista){
  var linhas=[COLUNAS_CSV.concat(["validade","situacao"]).join(";")];
  lista.forEach(function(r){
    var vals=COLUNAS_CSV.map(function(c){ return escaparCSV(r[c]); });
    vals.push(formatarData(validadeDe(r)));
    vals.push({"em-dia":"Em dia","vencendo":"Vencendo","vencida":"Vencida"}[situacaoDe(r)]);
    linhas.push(vals.join(";"));
  });
  return "\ufeff"+linhas.join("\r\n");
}
function modeloCSV(){
  return "\ufeff"+COLUNAS_CSV.join(";")+"\r\n"+
    ["Maria Exemplo da Silva","000.000.000-00","(31) 90000-0000","maria@exemplo.com","Rua Exemplo, 100, Centro, Belo Horizonte/MG",
     "Teologia","2024","IBF-0001","10/01/2026","10/01/2026","Linha de exemplo: apague antes de importar"].map(escaparCSV).join(";")+"\r\n";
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
    ano_conclusao:"ano_conclusao",ano_de_conclusao:"ano_conclusao",ano:"ano_conclusao",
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
      foto:"",observacoes:"",exemplo:false,historico:[]};
    cab.forEach(function(col,idx){ var destino=mapa[col]; if(destino) r[destino]=campos[idx]||""; });
    if(!r.nome){ ignoradas++; continue; }
    r.ano_conclusao=r.ano_conclusao?parseInt(r.ano_conclusao,10)||null:null;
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
    ["EXEMPLO Ana Beatriz Souza","Teologia",2023,"IBF-EX01",diasAtras(400),diasAtras(400)],
    ["EXEMPLO Carlos Eduardo Lima","Capelania",2024,"IBF-EX02",diasAtras(380),diasAtras(30)],
    ["EXEMPLO Fernanda Rocha Alves","Missões",2024,"IBF-EX03",diasAtras(355),diasAtras(200)],
    ["EXEMPLO José Miguel Santos","Teologia",2022,"IBF-EX04",diasAtras(340),diasAtras(10)],
    ["EXEMPLO Patrícia Gomes Ferreira","Educação Cristã",2025,"IBF-EX05",diasAtras(120),diasAtras(120)],
    ["EXEMPLO Rafael Teixeira Melo","Capelania",2025,"IBF-EX06",diasAtras(20),diasAtras(20)]
  ];
  return base.map(function(b,i){
    return {nome:b[0],cpf:"000.000.000-0"+i,telefone:"(31) 90000-000"+i,
      email:"exemplo"+(i+1)+"@exemplo.com",endereco:"Rua de Exemplo, "+(100+i)+", Belo Horizonte/MG",
      curso:b[1],ano_conclusao:b[2],numero_carteirinha:b[3],data_emissao:b[4],
      ultima_renovacao:"",ultima_atualizacao:b[5],foto:"",
      observacoes:"Cadastro fictício de exemplo. Remova em Importar / Exportar.",
      exemplo:true,historico:[]};
  });
}
if(typeof module!=="undefined" && module.exports){
  module.exports={hojeISO,parseDataISO,dataParaISO,formatarData,somarAnos,somarMeses,diasEntre,
    validadeDe,situacaoDe,revisaoPendente,linkWhatsApp,mensagemRenovacao,mensagemRevisao,
    correspondeBusca,filtrarRegistros,contagens,renovarRegistro,gerarCSV,modeloCSV,analisarCSV,registrosExemplo};
}

/* ---------- navegador ---------- */
if(typeof document!=="undefined"){
(function(){
var cfg=(typeof window!=="undefined" && window.IBF_CONFIG)||{};
var MODO_EQUIPE=!!(cfg.supabaseUrl && cfg.supabaseAnonKey);
var CHAVE_DADOS="ibf-ex-alunos-dados-v1";
var CHAVE_CONTA="ibf-ex-alunos-conta-local-v1";
var CHAVE_SESSAO="ibf-ex-alunos-sessao-v1";
var estado={registros:[],aba:"lista",usuario:"",token:""};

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
  excluir:async function(id){ lojaLocal.salvarTodos(lojaLocal.listar().filter(function(x){ return x.id!==id; })); }
};
function paraBanco(r){
  return {nome:r.nome,cpf:r.cpf||"",telefone:r.telefone||"",email:r.email||"",endereco:r.endereco||"",
    curso:r.curso||"",ano_conclusao:r.ano_conclusao||null,numero_carteirinha:r.numero_carteirinha||"",
    data_emissao:r.data_emissao||null,ultima_renovacao:r.ultima_renovacao||null,
    ultima_atualizacao:r.ultima_atualizacao||hojeISO(),foto:r.foto||"",observacoes:r.observacoes||"",
    exemplo:!!r.exemplo,historico:r.historico||[],atualizado_em:new Date().toISOString()};
}
function doBanco(r){
  return Object.assign({},r,{data_emissao:r.data_emissao||"",ultima_renovacao:r.ultima_renovacao||"",
    ultima_atualizacao:r.ultima_atualizacao||"",ano_conclusao:r.ano_conclusao||null,historico:r.historico||[]});
}
async function apiBanco(metodo,caminho,corpo){
  var resp=await fetch(cfg.supabaseUrl.replace(/\/$/,"")+"/rest/v1/"+caminho,{
    method:metodo,
    headers:{apikey:cfg.supabaseAnonKey,Authorization:"Bearer "+estado.token,
      "Content-Type":"application/json",Prefer:"return=representation"},
    body:corpo?JSON.stringify(corpo):undefined
  });
  if(!resp.ok) throw new Error("O banco recusou a operação ("+resp.status+"). Confira se sua conta está autorizada em ibf_equipe.");
  var texto=await resp.text();
  return texto?JSON.parse(texto):null;
}
var lojaEquipe={
  listar:async function(){ var l=await apiBanco("GET","ibf_ex_alunos?select=*&order=nome.asc"); return l.map(doBanco); },
  inserir:async function(r){ var l=await apiBanco("POST","ibf_ex_alunos",paraBanco(r)); return doBanco(l[0]); },
  atualizar:async function(r){ var l=await apiBanco("PATCH","ibf_ex_alunos?id=eq."+encodeURIComponent(r.id),paraBanco(r)); return doBanco(l[0]); },
  excluir:async function(id){ await apiBanco("DELETE","ibf_ex_alunos?id=eq."+encodeURIComponent(id)); }
};
function loja(){ return MODO_EQUIPE?lojaEquipe:lojaLocal; }
async function recarregar(){
  estado.registros=MODO_EQUIPE?await lojaEquipe.listar():lojaLocal.listar();
  desenhar();
}

/* ----- login ----- */
function prepararLogin(){
  var aviso=$("aviso-modo");
  if(!MODO_EQUIPE){
    var conta=localStorage.getItem(CHAVE_CONTA);
    aviso.hidden=false;
    aviso.textContent=conta
      ? "Modo de teste local: os dados ficam só neste aparelho. Não cadastre dados reais aqui."
      : "Primeiro acesso neste aparelho (modo de teste local): crie o e-mail e a senha da equipe para testar. Os dados ficam só neste aparelho; não cadastre dados reais aqui.";
    $("btn-login").textContent=conta?"Entrar":"Criar acesso de teste e entrar";
  }
  $("form-login").addEventListener("submit",async function(ev){
    ev.preventDefault();
    var email=$("login-email").value.trim().toLowerCase();
    var senha=$("login-senha").value;
    var erro=$("login-erro"); erro.hidden=true;
    try{
      if(MODO_EQUIPE){
        var resp=await fetch(cfg.supabaseUrl.replace(/\/$/,"")+"/auth/v1/token?grant_type=password",{
          method:"POST",headers:{apikey:cfg.supabaseAnonKey,"Content-Type":"application/json"},
          body:JSON.stringify({email:email,password:senha})});
        var dados=await resp.json().catch(function(){ return {}; });
        if(!resp.ok||!dados.access_token) throw new Error("E-mail ou senha não conferem.");
        estado.token=dados.access_token; estado.usuario=email;
        var equipe=await apiBanco("GET","ibf_equipe?select=user_id,nome");
        if(!equipe.length) throw new Error("Sua conta existe, mas ainda não foi autorizada na equipe do IBF. Peça a liberação a quem administra a plataforma.");
        sessionStorage.setItem(CHAVE_SESSAO,JSON.stringify({token:estado.token,usuario:email}));
      }else{
        var hash=await sha256(email+"|"+senha);
        var salva=localStorage.getItem(CHAVE_CONTA);
        if(!salva){
          localStorage.setItem(CHAVE_CONTA,JSON.stringify({email:email,hash:hash}));
        }else{
          var conta=JSON.parse(salva);
          if(conta.email!==email||conta.hash!==hash) throw new Error("E-mail ou senha não conferem neste aparelho.");
        }
        estado.usuario=email;
        sessionStorage.setItem(CHAVE_SESSAO,JSON.stringify({usuario:email,local:true}));
      }
      await entrar();
    }catch(e){
      erro.textContent=e.message||"Não foi possível entrar."; erro.hidden=false;
    }
  });
  $("btn-sair").addEventListener("click",function(){
    sessionStorage.removeItem(CHAVE_SESSAO); location.reload();
  });
}
async function restaurarSessao(){
  try{
    var s=JSON.parse(sessionStorage.getItem(CHAVE_SESSAO)||"null");
    if(!s) return false;
    if(MODO_EQUIPE){ if(!s.token) return false; estado.token=s.token; }
    else if(!s.local) return false;
    estado.usuario=s.usuario||"";
    await entrar();
    return true;
  }catch(e){ sessionStorage.removeItem(CHAVE_SESSAO); return false; }
}
async function entrar(){
  $("tela-login").hidden=true; $("app").hidden=false;
  $("usuario-logado").textContent=estado.usuario;
  if(!MODO_EQUIPE){
    var b=$("banner-modo"); b.hidden=false;
    b.textContent="Modo de teste local — dados guardados só neste aparelho. Não cadastre dados reais aqui.";
  }
  await recarregar();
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
    Array.from(new Set(estado.registros.map(function(r){ return r.curso; }).filter(Boolean))).sort(),"Todos os cursos");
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
      "<td>"+esc(r.curso||"—")+(r.ano_conclusao?'<br><small class="miudo">concluiu em '+esc(r.ano_conclusao)+"</small>":"")+"</td>"+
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
  $("area-lista").hidden=aba==="importar";
  $("area-importar").hidden=aba!=="importar";
  desenhar();
}
function porId(id){ return estado.registros.find(function(r){ return String(r.id)===String(id); }); }

/* ----- modal ----- */
function abrirModal(titulo,html){ $("modal-titulo").textContent=titulo; $("modal-corpo").innerHTML=html; $("modal").hidden=false; }
function fecharModal(){ $("modal").hidden=true; $("modal-corpo").innerHTML=""; }
function campo(rotulo,id,valor,tipo,extra){
  return "<label>"+esc(rotulo)+'<input id="f-'+id+'" type="'+(tipo||"text")+'" value="'+esc(valor||"")+'" '+(extra||"")+"></label>";
}
function abrirFormulario(r){
  var novo=!r;
  r=r||{nome:"",cpf:"",telefone:"",email:"",endereco:"",curso:"",ano_conclusao:"",
    numero_carteirinha:"",data_emissao:hojeISO(),ultima_atualizacao:hojeISO(),foto:"",observacoes:""};
  abrirModal(novo?"Novo ex-aluno":"Editar cadastro",
    '<form id="form-cadastro"><div class="form-grade">'+
    '<div class="inteiro">'+campo("Nome completo *","nome",r.nome,"text","required")+"</div>"+
    campo("CPF","cpf",r.cpf,"text",'inputmode="numeric" placeholder="000.000.000-00"')+
    campo("Telefone / WhatsApp","telefone",r.telefone,"tel",'placeholder="(31) 90000-0000"')+
    campo("E-mail","email",r.email,"email")+
    campo("Curso concluído","curso",r.curso)+
    campo("Ano de conclusão","ano_conclusao",r.ano_conclusao,"number",'min="1950" max="2100"')+
    campo("Número da carteirinha","numero_carteirinha",r.numero_carteirinha)+
    campo("Data de emissão da carteirinha","data_emissao",r.data_emissao,"date")+
    campo("Última atualização de dados","ultima_atualizacao",r.ultima_atualizacao,"date")+
    '<div class="inteiro">'+campo("Endereço","endereco",r.endereco)+"</div>"+
    '<label class="inteiro">Foto (opcional)<input id="f-foto-arquivo" type="file" accept="image/*"></label>'+
    '<label class="inteiro">Observações<textarea id="f-observacoes" rows="3">'+esc(r.observacoes||"")+"</textarea></label>"+
    "</div>"+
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
    var dados=Object.assign({},r,{
      nome:val("nome"),cpf:val("cpf"),telefone:val("telefone"),email:val("email"),
      endereco:val("endereco"),curso:val("curso"),
      ano_conclusao:val("ano_conclusao")?parseInt(val("ano_conclusao"),10):null,
      numero_carteirinha:val("numero_carteirinha"),data_emissao:val("data_emissao"),
      ultima_atualizacao:val("ultima_atualizacao")||hojeISO(),
      observacoes:$("f-observacoes").value.trim(),foto:fotoNova,
      exemplo:!!r.exemplo,historico:r.historico||[],ultima_renovacao:r.ultima_renovacao||""});
    if(!dados.nome){ toast("Informe o nome completo."); return; }
    try{
      if(novo) await loja().inserir(dados); else await loja().atualizar(dados);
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
    '<div class="miudo">Carteirinha '+esc(r.numero_carteirinha||"—")+" · validade "+formatarData(validadeDe(r))+"</div></div></div>"+
    '<div class="dados">'+
    linhaDado("CPF",r.cpf)+linhaDado("Telefone / WhatsApp",r.telefone)+
    linhaDado("E-mail",r.email)+linhaDado("Endereço",r.endereco)+
    linhaDado("Curso concluído",r.curso)+linhaDado("Ano de conclusão",r.ano_conclusao)+
    linhaDado("Data de emissão",formatarData(r.data_emissao))+
    linhaDado("Última renovação",r.ultima_renovacao?formatarData(r.ultima_renovacao):"nenhuma")+
    linhaDado("Validade da carteirinha",formatarData(validadeDe(r)))+
    linhaDado("Última atualização de dados",formatarData(r.ultima_atualizacao))+
    "</div>"+
    (r.observacoes?'<p><strong>Observações:</strong> '+esc(r.observacoes)+"</p>":"")+
    '<div class="historico"><strong>Histórico de renovações</strong>'+
    (hist.length?"<ul>"+hist.map(function(h){
      return "<li>Renovada em "+formatarData(h.data)+" · validade anterior "+formatarData(h.validade_anterior)+
        " · nova validade "+formatarData(h.nova_validade)+"</li>"; }).join("")+"</ul>"
      :'<p class="nota">Nenhuma renovação registrada ainda.</p>')+"</div>"+
    '<div class="acoes-ficha">'+
    '<button class="btn primario" id="ficha-renovar">Renovar por mais 1 ano</button>'+
    '<button class="btn whats" id="ficha-whats">WhatsApp de renovação</button>'+
    '<button class="btn" id="ficha-revisao">Registrar revisão de dados</button>'+
    '<button class="btn" id="ficha-editar">Editar</button>'+
    '<button class="btn perigo-suave" id="ficha-excluir">Excluir</button></div>');
  $("ficha-renovar").onclick=function(){ confirmarRenovacao(r); };
  $("ficha-whats").onclick=function(){ abrirWhatsApp(r,mensagemRenovacao(r),"Mensagem de renovação"); };
  $("ficha-revisao").onclick=function(){ registrarRevisao(r); };
  $("ficha-editar").onclick=function(){ abrirFormulario(r); };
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
    for(var i=0,lista=registrosExemplo();i<lista.length;i++) await loja().inserir(lista[i]);
    await recarregar(); trocarAba("lista");
    toast("Exemplos carregados, marcados como EXEMPLO.");
  }catch(e){ toast(e.message); }
}
async function removerExemplos(){
  var exemplos=estado.registros.filter(function(r){ return r.exemplo; });
  if(!exemplos.length){ toast("Não há exemplos para remover."); return; }
  try{
    for(var i=0;i<exemplos.length;i++) await loja().excluir(exemplos[i].id);
    await recarregar(); toast(exemplos.length+" exemplo(s) removido(s). Cadastros reais intactos.");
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
      for(var i=0;i<resultado.registros.length;i++){ await loja().inserir(resultado.registros[i]); importados++; }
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
