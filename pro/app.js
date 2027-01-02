// TirzaFit Pro: painel web do profissional (base). Sem build e sem biblioteca: fala direto com o Supabase.
// A chave abaixo é a "anon" (PÚBLICA por desenho). Quem protege os dados é a RLS do banco:
// o profissional só vê paciente com consulta confirmada (ou acompanhamento contínuo autorizado, v1.9) E só o que o paciente
// autorizou. Tudo que ele abre vai para o log.
// Todo texto vindo do banco entra por textContent (nunca innerHTML).
'use strict';
const SUPA = 'https://yktmogpfkewnswbiyqtq.supabase.co';
const ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InlrdG1vZ3Bma2V3bnN3Yml5cXRxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTg1MTIyMzcsImV4cCI6MjExNDA4ODIzN30.YEHhhqYLypmxJ1Idt36tQajiJNIz-lvhtf09MLs-nSI';
const OCIOSO_MS = 30 * 60 * 1000; // sai sozinho depois de 30 min parado
const KEY = 'tirzafit.pro.sessao';

const $ = (id) => document.getElementById(id);
let sessao = null;
let pro = null;
let cfg = {};
let ocioso = null;

// ------------------------------------------------------------------ util
function el(tag, attrs, ...filhos) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const f of filhos.flat(Infinity)) if (f != null && f !== false) e.append(f instanceof Node ? f : document.createTextNode(String(f)));
  return e;
}
function encher(box, ...filhos) {
  box.replaceChildren(...filhos.flat(Infinity).filter((f) => f != null && f !== false));
}
function novaAba() { // abre já no clique (senão o navegador bloqueia) e corta o acesso de volta ao painel
  const w = window.open('about:blank', '_blank');
  if (w) w.opener = null;
  return w;
}
const p2 = (n) => String(n).padStart(2, '0');
const DIAS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const quando = (iso) => { const d = new Date(iso); return `${DIAS[d.getDay()]}, ${p2(d.getDate())}/${p2(d.getMonth() + 1)} às ${p2(d.getHours())}:${p2(d.getMinutes())}`; };
const dataHora = (iso) => { const d = new Date(iso); return `${p2(d.getDate())}/${p2(d.getMonth() + 1)}/${d.getFullYear()} ${p2(d.getHours())}:${p2(d.getMinutes())}`; };
const preco = (c) => (c ? 'R$ ' + (c / 100).toFixed(2).replace('.', ',') : 'Sem custo');
const STATUS = {confirmada: 'Confirmada', concluida: 'Concluída', cancelada: 'Cancelada', aguardando_pagamento: 'Aguardando pagamento', expirada: 'Expirada'};
const ESC = {ficha: 'Ficha', avaliacao: 'Avaliação física', doses: 'Aplicações', sintomas: 'Sintomas', exames: 'Exames'};
const SN = {nao: 'Não', sim: 'Sim', nao_sei: 'Não sabe'};
const GEST = {nao: 'Não', gestante: 'Gestante', amamentando: 'Amamentando', tentando: 'Tentando engravidar', nao_se_aplica: 'Não se aplica'};

async function api(path, {method = 'GET', body, headers = {}} = {}) {
  if (sessao && sessao.expira - Date.now() < 60000) await renovar();
  const r = await fetch(SUPA + path, {
    method,
    headers: {apikey: ANON, 'Content-Type': 'application/json', ...(sessao ? {Authorization: 'Bearer ' + sessao.access} : {}), ...headers},
    body: body == null ? undefined : JSON.stringify(body),
  });
  const t = await r.text();
  let j = null;
  try { j = t ? JSON.parse(t) : null; } catch (e) { j = null; }
  if (r.status === 401 && sessao) { sair('Sua sessão venceu. Entre de novo.'); throw new Error('sessao'); }
  return {ok: r.ok, status: r.status, json: j};
}
const rpc = (fn, args) => api('/rest/v1/rpc/' + fn, {method: 'POST', body: args || {}});
const msgErro = (r) => String((r.json && (r.json.message || r.json.msg || r.json.error_description)) || 'Não deu certo. Tente de novo.');

// ------------------------------------------------------------------ sessão
function guardar(j) {
  sessao = {access: j.access_token, refresh: j.refresh_token, expira: Date.now() + (j.expires_in || 3600) * 1000, email: j.user && j.user.email};
  sessionStorage.setItem(KEY, JSON.stringify(sessao)); // some ao fechar a aba
}
async function renovar() {
  const r = await fetch(SUPA + '/auth/v1/token?grant_type=refresh_token', {method: 'POST', headers: {apikey: ANON, 'Content-Type': 'application/json'}, body: JSON.stringify({refresh_token: sessao.refresh})});
  if (r.ok) guardar(await r.json()); else sair('Sua sessão venceu. Entre de novo.');
}
function sair(msg) {
  if (sessao) fetch(SUPA + '/auth/v1/logout', {method: 'POST', headers: {apikey: ANON, Authorization: 'Bearer ' + sessao.access}}).catch(() => {});
  sessao = null; pro = null;
  sessionStorage.removeItem(KEY);
  $('tela-app').hidden = true; $('tela-login').hidden = false;
  $('erro-login').textContent = msg || '';
}
function mexeu() {
  clearTimeout(ocioso);
  ocioso = setTimeout(() => sessao && sair('Saímos por segurança (30 min sem uso).'), OCIOSO_MS);
}
['click', 'keydown', 'scroll'].forEach((ev) => document.addEventListener(ev, mexeu, {passive: true}));

// v2.0: verificador de robô no login (Cloudflare Turnstile; o Supabase confere o token com a chave secreta).
const TURNSTILE_SITE_KEY = '0x4AAAAAAHIiQT_yFiy54wjc';
let captchaToken = null;
let captchaId = null;
function montarCaptcha() {
  if (captchaId !== null || !window.turnstile || !$('captcha')) return;
  captchaId = window.turnstile.render('#captcha', {sitekey: TURNSTILE_SITE_KEY, language: 'pt-br', theme: 'light',
    callback: (t) => { captchaToken = t; }, 'expired-callback': () => { captchaToken = null; }, 'error-callback': () => { captchaToken = null; }});
}
function novoCaptcha() { captchaToken = null; if (captchaId !== null && window.turnstile) window.turnstile.reset(captchaId); }
const esperaCaptcha = setInterval(() => { if (window.turnstile) { clearInterval(esperaCaptcha); montarCaptcha(); } }, 300);

$('form-login').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('erro-login').textContent = '';
  if (!captchaToken) { $('erro-login').textContent = 'Confirme que você não é um robô (caixa acima do botão).'; return; }
  const r = await fetch(SUPA + '/auth/v1/token?grant_type=password', {method: 'POST', headers: {apikey: ANON, 'Content-Type': 'application/json'},
    body: JSON.stringify({email: $('email').value.trim().toLowerCase(), password: $('senha').value, gotrue_meta_security: {captcha_token: captchaToken}})});
  novoCaptcha(); // o token vale 1 vez
  if (!r.ok) {
    const j = await r.json().catch(() => ({}));
    $('erro-login').textContent = /captcha/i.test(JSON.stringify(j)) ? 'Verificação de robô falhou. Faça de novo.' : r.status === 400 ? 'E-mail ou senha não conferem.' : 'Não deu certo. Tente de novo.';
    return;
  }
  guardar(await r.json());
  $('senha').value = '';
  iniciar();
});
$('sair').addEventListener('click', () => sair());

// ------------------------------------------------------------------ início
async function iniciar() {
  const r = await api('/rest/v1/profissionais?select=*&limit=1&user_id=eq.' + encodeURIComponent(await meuId()));
  pro = r.ok && r.json && r.json[0];
  if (!pro) { sair('Esta conta não tem perfil de profissional.'); return; }
  const c = await api('/rest/v1/tele_config?select=chave,valor');
  cfg = {}; (c.json || []).forEach((x) => (cfg[x.chave] = x.valor));
  $('faixa-teste').hidden = !(cfg.modo === 'teste' || pro.teste);
  $('pro-nome').textContent = pro.nome;
  $('pro-reg').textContent = `${pro.conselho} ${pro.registro}/${pro.uf} · ${pro.status === 'verificado' ? 'registro conferido' : 'aguardando conferência do registro'}`;
  $('tela-login').hidden = true; $('tela-app').hidden = false;
  mexeu();
  aba('agenda');
}
async function meuId() {
  const r = await api('/auth/v1/user');
  return r.ok && r.json ? r.json.id : '';
}

document.querySelectorAll('.abas button').forEach((b) => b.addEventListener('click', () => aba(b.dataset.aba)));
$('voltar').addEventListener('click', () => aba('agenda'));
function aba(nome) {
  document.querySelectorAll('.abas button').forEach((b) => b.classList.toggle('on', b.dataset.aba === nome));
  const pai = nome === 'acompanhado' ? 'acomp' : nome === 'paciente' ? 'agenda' : nome;
  document.querySelectorAll('.abas button').forEach((b) => b.classList.toggle('on', b.dataset.aba === pai));
  ['agenda', 'paciente', 'acomp', 'acompanhado', 'horarios', 'perfil'].forEach((a) => ($('aba-' + a).hidden = a !== nome));
  if (nome === 'agenda') carregarAgenda();
  if (nome === 'acomp') carregarAcomp();
  if (nome === 'horarios') carregarHorarios();
  if (nome === 'perfil') carregarPerfil();
}

// ------------------------------------------------------------------ agenda
async function carregarAgenda() {
  const box = $('lista-agenda');
  encher(box, el('p', {class: 'sub'}, 'Carregando...'));
  const r = await rpc('pro_agenda');
  if (!r.ok) { encher(box, el('p', {class: 'erro'}, msgErro(r))); return; }
  const agora = Date.now();
  const lista = r.json || [];
  const prox = lista.filter((c) => c.status === 'confirmada' && Date.parse(c.fim) + 2 * 3600000 > agora).sort((a, b) => a.inicio.localeCompare(b.inicio));
  const resto = lista.filter((c) => !prox.includes(c));
  encher(box, 
    el('h3', {}, `Próximas (${prox.length})`),
    prox.length ? prox.map(cardConsulta) : el('p', {class: 'sub'}, 'Nenhuma consulta confirmada por enquanto.'),
    resto.length ? el('h3', {class: 'mt24'}, 'Histórico') : null,
    resto.slice(0, 50).map(cardConsulta),
  );
}
function cardConsulta(c) {
  const ativa = c.status === 'confirmada';
  return el('div', {class: 'card cons'},
    el('div', {class: 'q'}, el('b', {}, c.paciente_nome), quando(c.inicio),
      el('div', {}, (c.autorizacoes || []).length ? c.autorizacoes.map((a) => el('span', {class: 'tag'}, ESC[a] || a)) : el('span', {class: 'tag nao'}, 'nada autorizado'))),
    el('span', {class: 'pill ' + c.status}, STATUS[c.status] || c.status),
    // v2.0: consulta cancelada/expirada não dá acesso à ficha (o servidor recusa): sem botão, com o motivo
    c.status === 'confirmada' || c.status === 'concluida'
      ? el('button', {class: 'btn-linha', onclick: () => abrirPaciente(c)}, 'Abrir paciente')
      : el('p', {class: 'mini'}, c.status === 'cancelada' ? 'Consulta cancelada: a ficha do paciente fica fechada.' : 'Sem acesso à ficha nesta situação.'),
    ativa ? el('button', {class: 'btn', onclick: () => entrarVideo(c.consulta_id)}, 'Entrar no vídeo') : null,
  );
}
async function entrarVideo(id) {
  const w = novaAba();
  const r = await rpc('entrar_sala', {p_consulta: id});
  if (!r.ok) { if (w) w.close(); alert(msgErro(r)); return; }
  const url = r.json + '#config.prejoinConfig.enabled=true&config.disableDeepLinking=true&userInfo.displayName=' + encodeURIComponent(JSON.stringify(pro.nome.replace(/\s*\[TESTE\]/, '')));
  if (w) w.location.href = url; else alert('Libere as janelas (pop-up) deste site para abrir o vídeo.');
}

// ------------------------------------------------------------------ paciente
async function abrirPaciente(c) {
  aba('paciente');
  const box = $('paciente');
  encher(box, el('p', {class: 'sub'}, 'Carregando...'));
  const r = await rpc('pro_ver_paciente', {p_paciente: c.paciente_id});
  if (!r.ok) { encher(box, el('p', {class: 'erro'}, 'Sem acesso a este paciente.')); return; }
  const d = r.json;
  const f = d.ficha;
  const nao = (o) => el('p', {class: 'bloq'}, `O paciente não autorizou ${o}.`);
  const ativa = c.status === 'confirmada';
  encher(box, 
    el('div', {class: 'card cons'},
      el('div', {class: 'q'}, el('h2', {}, c.paciente_nome), quando(c.inicio) + ' · ' + (STATUS[c.status] || c.status)),
      ativa ? el('button', {class: 'btn', onclick: () => entrarVideo(c.consulta_id)}, 'Entrar no vídeo') : null,
      ativa ? el('button', {class: 'btn-linha', onclick: () => concluir(c)}, 'Marcar como concluída') : null,
      ativa ? el('button', {class: 'btn-linha btn-perigo', onclick: () => cancelar(c)}, 'Cancelar') : null),
    el('div', {}, 'Autorizou: ', (d.autorizacoes || []).length ? d.autorizacoes.map((a) => el('span', {class: 'tag'}, ESC[a] || a)) : el('span', {class: 'tag nao'}, 'nada')),
    el('div', {class: 'card'}, el('h3', {}, 'Ficha pré-consulta'), f ? fichaDl(f, d) : nao('a ficha')),
    el('div', {class: 'grid2'},
      el('div', {class: 'card'}, el('h3', {}, 'Avaliação física e peso'), d.avaliacao ? tabelaAvaliacao(d.avaliacao) : nao('a avaliação física')),
      el('div', {class: 'card'}, el('h3', {}, 'Aplicações registradas'), d.doses ? tabelaDoses(d.doses) : nao('o histórico de aplicações'))),
    el('div', {class: 'card'}, el('h3', {}, 'Sintomas'), d.sintomas ? tabelaSintomas(d.sintomas) : nao('os sintomas')),
    pro.tipo === 'medico' ? el('div', {class: 'card'}, el('h3', {}, 'Receita digital'),
      el('p', {class: 'sub'}, 'A prescrição é feita por você na Memed, com seu certificado ICP-Brasil (o TirzaFit não sugere remédio nem dose).'),
      el('button', {class: 'btn-linha', disabled: true, title: 'Integração em preparação'}, 'Prescrever na Memed (em preparação)')) : null,
    blocoNotas(c, d.notas || []),
  );
}
function fichaDl(f, d) {
  const linhas = [
    ['Nome', f.nome], ['Nascimento', f.nascimento ? f.nascimento.split('-').reverse().join('/') : '-'], ['Sexo', {f: 'Feminino', m: 'Masculino', outro: 'Outro'}[f.sexo] || '-'],
    ['Doenças', f.comorbidades], ['Remédios em uso', f.remedios], ['Alergias', f.alergias], ['Cirurgias', f.cirurgias],
    ['Gravidez/amamentação', GEST[f.gestacao]], ['Pancreatite', SN[f.pancreatite]], ['Câncer medular de tireoide/MEN2 (pessoal ou família)', SN[f.tireoide_men2_familia]],
    ['Pressão', f.pressao], ['Glicemia', f.glicemia], ['Objetivo', f.objetivo],
  ];
  const ex = Array.isArray(f.exames) ? f.exames : [];
  return el('div', {},
    el('dl', {}, linhas.map(([k, v]) => [el('dt', {}, k), el('dd', {}, v || '-')])),
    el('p', {class: 'mini'}, `Preenchida em ${dataHora(f.criado_em)} · ${d.fichas_versoes || 1} versão(ões) guardada(s). Respostas do paciente, sem interpretação automática.`),
    el('h3', {class: 'mt14'}, 'Exames'),
    !ex.length ? el('p', {class: 'sub'}, 'Nenhum exame anexado.') : !d.exames_ok ? el('p', {class: 'bloq'}, 'O paciente não autorizou abrir os exames.') :
      ex.map((x) => el('button', {class: 'btn-linha m4', onclick: () => abrirExame(x, f, d)}, '📄 ' + x.nome)),
  );
}
async function abrirExame(x, f) {
  const w = novaAba();
  const r = await api('/storage/v1/object/sign/exames/' + x.path.split('/').map(encodeURIComponent).join('/'), {method: 'POST', body: {expiresIn: 120}});
  if (!r.ok || !r.json || !r.json.signedURL) { if (w) w.close(); alert('Não foi possível abrir (autorização retirada?).'); return; }
  rpc('registrar_acesso', {p_paciente: f.paciente_id || x.path.split('/')[0], p_acao: 'viu_exame', p_detalhe: x.nome});
  const url = SUPA + '/storage/v1' + r.json.signedURL;
  if (w) w.location.href = url; else alert('Libere as janelas (pop-up) deste site para abrir o exame.');
}
function tabela(cab, linhas) {
  if (!linhas.length) return el('p', {class: 'sub'}, 'Sem registros no período.');
  return el('table', {}, el('thead', {}, el('tr', {}, cab.map((h) => el('th', {}, h)))), el('tbody', {}, linhas.map((l) => el('tr', {}, l.map((v) => el('td', {}, v == null ? '-' : String(v)))))));
}
const rodape = (b) => el('p', {class: 'mini'}, `Enviado pelo paciente em ${dataHora(b.em)} · período ${b.conteudo.periodo || '-'} · ${b.conteudo.origem || ''}`);
function tabelaAvaliacao(b) {
  const c = b.conteudo;
  return el('div', {}, tabela(['Data', 'Peso', 'Gordura (faixa)', 'Método', 'Cintura'], (c.avaliacoes || []).map((a) => [a.data, a.pesoKg ? a.pesoKg + ' kg' : '-', a.gordura, a.metodo, a.cintura])),
    (c.pesos || []).length ? el('p', {class: 'mini'}, 'Peso: ' + c.pesos.map((p) => `${p.data} ${p.kg} kg`).join(' · ')) : null, rodape(b));
}
function tabelaDoses(b) {
  const c = b.conteudo;
  const rx = c.receita;
  return el('div', {}, rx ? el('p', {class: 'mini'}, `Receita cadastrada pelo paciente: ${rx.doseMg} mg · ${rx.aparelho}${rx.medico ? ' · ' + rx.medico : ''}`) : null,
    tabela(['Data', 'mg', 'UI', 'Aparelho', 'Local'], (c.doses || []).map((d) => [d.data, d.mg, d.ui, d.aparelho, d.local])), rodape(b));
}
function tabelaSintomas(b) {
  const c = b.conteudo;
  return el('div', {}, tabela(['Data', 'Nota do dia', 'Resumo', 'Obs.'], (c.sintomas || []).map((s) => [s.data, s.nota, s.resumo, s.obs])), rodape(b));
}
function blocoNotas(c, notas) {
  const daConsulta = notas.filter((n) => n.consulta_id === c.consulta_id);
  const outras = notas.filter((n) => n.consulta_id !== c.consulta_id);
  const ultima = daConsulta[0];
  const txt = el('textarea', {rows: 6, maxlength: 20000, placeholder: 'Anotações da consulta (anamnese, conduta, orientações). Fica guardado por 20 anos: não se apaga, cada correção vira uma nova versão.'});
  if (ultima) txt.value = ultima.texto;
  const msg = el('p', {class: 'ok'});
  const salvar = el('button', {class: 'btn', onclick: async () => {
    if (!txt.value.trim()) return;
    salvar.disabled = true;
    const r = await rpc('nova_nota', {p_consulta: c.consulta_id, p_texto: txt.value.trim()});
    salvar.disabled = false;
    if (!r.ok) { msg.className = 'erro'; msg.textContent = msgErro(r); return; }
    msg.className = 'ok'; msg.textContent = 'Salvo como nova versão.';
    abrirPaciente(c);
  }}, ultima ? 'Salvar nova versão' : 'Salvar nota');
  return el('div', {class: 'card'}, el('h3', {}, 'Prontuário · notas desta consulta'),
    c.status === 'confirmada' || c.status === 'concluida' ? [txt, el('div', {class: 'mt10'}, salvar), msg] : el('p', {class: 'sub'}, 'Consulta cancelada: sem novas notas.'),
    daConsulta.map((n, i) => el('div', {class: 'nota' + (i ? ' antiga' : '')}, el('div', {class: 'mini'}, `Versão ${n.versao} · ${dataHora(n.em)}${i ? ' (substituída)' : ''}`), n.texto)),
    outras.length ? el('h3', {class: 'mt18'}, 'Consultas anteriores') : null,
    outras.map((n) => el('div', {class: 'nota antiga'}, el('div', {class: 'mini'}, `Versão ${n.versao} · ${dataHora(n.em)}`), n.texto)));
}
async function concluir(c) {
  if (!confirm('Marcar a consulta como concluída?')) return;
  const r = await rpc('concluir_consulta', {p_consulta: c.consulta_id});
  if (!r.ok) return alert(msgErro(r));
  c.status = 'concluida'; abrirPaciente(c);
}
async function cancelar(c) {
  const motivo = prompt('Motivo do cancelamento (o paciente vê):', 'Imprevisto do profissional');
  if (motivo == null) return;
  const r = await rpc('cancelar_consulta', {p_consulta: c.consulta_id, p_motivo: motivo});
  if (!r.ok) return alert(msgErro(r));
  aba('agenda');
}

// ------------------------------------------------------------------ acompanhamento contínuo (v1.9)
// Só aparece quem autorizou. Revogou = sai da lista e a função do banco recusa abrir. Abrir registra no log (o paciente vê).
// Alertas vêm do celular do paciente (perda > ~1%/semana, Escudo baixo, sintomas fortes repetidos): só sinais para olhar.
// O histórico de aplicações é como o paciente registrou: o TirzaFit não sugere nem calcula dose.
const ESC_AC = {peso: 'Peso', escudo: 'Escudo do Músculo', proteina: 'Proteína e água', treinos: 'Treinos', sintomas: 'Sintomas', avaliacao: 'Avaliação física', doses: 'Aplicações'};
const STATUS_PLANO = {enviado: 'Aguardando o paciente aceitar', aceito: 'Aceito pelo paciente', recusado: 'Recusado', substituido: 'Substituído', cancelado: 'Cancelado (acompanhamento revogado)'};
const dataCurta = (k) => (k ? String(k).slice(0, 10).split('-').reverse().slice(0, 2).join('/') : '-');
const num1 = (n) => (n == null ? '-' : String(Math.round(n * 10) / 10).replace('.', ','));
let acompAtual = null;

async function carregarAcomp() {
  const box = $('lista-acomp');
  encher(box, el('p', {class: 'sub'}, 'Carregando...'));
  const r = await rpc('pro_acompanhados');
  if (!r.ok) { encher(box, el('p', {class: 'erro'}, msgErro(r))); return; }
  const lista = (r.json || []).slice().sort((a, b) => (b.alertas || []).length - (a.alertas || []).length || a.nome.localeCompare(b.nome));
  const comAlerta = lista.filter((x) => (x.alertas || []).length).length;
  encher(box,
    el('h3', {}, `${lista.length} ${lista.length === 1 ? 'paciente' : 'pacientes'} em acompanhamento${comAlerta ? ` · ${comAlerta} com alerta` : ''}`),
    lista.length ? lista.map(cardAcomp) : el('p', {class: 'sub'}, 'Nenhum paciente autorizou acompanhamento contínuo ainda. O paciente autoriza pelo app, em Perfil > Meu profissional.'),
  );
}
function cardAcomp(a) {
  const al = a.alertas || [];
  return el('div', {class: 'card cons' + (al.length ? ' temalerta' : ''), 'data-acomp': a.acomp_id},
    el('div', {class: 'q'}, el('b', {}, a.nome),
      el('span', {class: 'mini'}, `desde ${dataHora(a.desde).slice(0, 10)} · ${a.ultimo_envio ? 'dados de ' + dataHora(a.ultimo_envio) : 'ainda sem dados enviados'}`),
      el('div', {}, (a.escopos || []).map((e) => el('span', {class: 'tag'}, ESC_AC[e] || e))),
      al.length ? el('div', {}, al.map((x) => el('span', {class: 'alerta'}, '⚠ ' + x.texto))) : null),
    a.planos_pendentes ? el('span', {class: 'pill'}, `${a.planos_pendentes} plano aguardando`) : null,
    el('button', {class: 'btn', onclick: () => abrirAcomp(a.acomp_id)}, 'Abrir evolução'));
}

async function abrirAcomp(id) {
  aba('acompanhado');
  const box = $('acompanhado');
  encher(box, el('p', {class: 'sub'}, 'Carregando...'));
  const r = await rpc('pro_ver_acompanhado', {p_acomp: id});
  if (!r.ok) { acompAtual = null; encher(box, el('p', {class: 'erro'}, 'Sem acesso: o paciente revogou o acompanhamento ou ele não existe mais.')); return; }
  const d = r.json;
  acompAtual = d;
  const D = d.dados || {};
  const tem = (e) => (d.escopos || []).includes(e);
  const nao = (o) => el('p', {class: 'bloq'}, `O paciente não autorizou ${o}.`);
  const semDado = () => el('p', {class: 'sub'}, 'Autorizado, mas o app ainda não mandou dados.');
  const bloco = (e, titulo, fn) => el('div', {class: 'card'}, el('h3', {}, titulo), !tem(e) ? nao(titulo.toLowerCase()) : D[e] ? [fn(D[e].conteudo), el('p', {class: 'mini'}, `Enviado pelo app em ${dataHora(D[e].em)} · registrado pelo paciente`)] : semDado());
  const alertas = Object.values(D).flatMap((x) => (x.conteudo && x.conteudo.alertas) || []);
  encher(box,
    el('div', {class: 'so-imprime'}, el('div', {class: 'marca'}, 'TirzaFit ', el('b', {}, 'Pro')), el('p', {class: 'mini'}, `Relatório de acompanhamento · ${pro.nome} (${pro.conselho} ${pro.registro}/${pro.uf}) · gerado em ${dataHora(new Date().toISOString())}`)),
    el('div', {class: 'card cons'},
      el('div', {class: 'q'}, el('h2', {}, d.nome), el('span', {class: 'mini'}, `Acompanhamento contínuo desde ${dataHora(d.desde).slice(0, 10)}`),
        el('div', {}, 'Autorizou: ', (d.escopos || []).map((e) => el('span', {class: 'tag'}, ESC_AC[e] || e))))),
    alertas.length ? el('div', {class: 'card temalerta'}, el('h3', {}, 'Alertas'), alertas.map((x) => el('div', {class: 'alerta'}, '⚠ ' + x.texto)),
      el('p', {class: 'mini'}, 'Sinais calculados com o que o paciente registrou. Não é diagnóstico.')) : null,
    el('div', {class: 'grid2'}, bloco('peso', 'Peso', vPeso), bloco('escudo', 'Escudo do Músculo', vEscudo)),
    el('div', {class: 'grid2'}, bloco('proteina', 'Proteína e água', vProteina), bloco('treinos', 'Treinos', vTreinos)),
    bloco('sintomas', 'Sintomas', vSintomas),
    el('div', {class: 'grid2'}, bloco('avaliacao', 'Avaliação física', vAvaliacao), bloco('doses', 'Histórico de aplicações', vDoses)),
    blocoPlanos(d),
    el('p', {class: 'mini so-imprime'}, 'Dados registrados pelo paciente no app TirzaFit e compartilhados com autorização (LGPD). O TirzaFit não sugere remédio nem dose.'),
  );
}

function grafLinha(pts) { // pts = [{x: rótulo, y: número}]
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'graf'); svg.setAttribute('viewBox', '0 0 300 130'); svg.setAttribute('preserveAspectRatio', 'none');
  if (pts.length < 2) return el('p', {class: 'sub'}, 'Poucos pontos para o gráfico.');
  const ys = pts.map((p) => p.y);
  const min = Math.min(...ys) - 0.5;
  const max = Math.max(...ys) + 0.5;
  const xy = pts.map((p, i) => [10 + (i * 280) / (pts.length - 1), 120 - ((p.y - min) / (max - min)) * 110]);
  const pl = document.createElementNS(NS, 'polyline');
  pl.setAttribute('points', xy.map((c) => c.join(',')).join(' ')); pl.setAttribute('fill', 'none'); pl.setAttribute('stroke', '#C6F432'); pl.setAttribute('stroke-width', '2.5');
  svg.append(pl);
  xy.forEach((c) => { const ci = document.createElementNS(NS, 'circle'); ci.setAttribute('cx', c[0]); ci.setAttribute('cy', c[1]); ci.setAttribute('r', '3'); ci.setAttribute('fill', '#C6F432'); svg.append(ci); });
  return svg;
}
function barras(vals, rotulos, baixo) {
  const max = Math.max(1, ...vals.filter((v) => v != null));
  const b = el('div', {class: 'barras'});
  vals.forEach((v) => { const d = el('div', {class: v == null ? 'vazio' : baixo && baixo(v) ? 'baixo' : ''}); d.style.height = `${v == null ? 4 : Math.max(4, (v / max) * 100)}%`; d.title = v == null ? 'sem dado' : String(v); b.append(d); });
  return [b, el('div', {class: 'rotulos'}, rotulos.map((t) => el('span', {}, t)))];
}
function vPeso(c) {
  const s = c.serie || [];
  const ult = s[s.length - 1];
  return el('div', {},
    el('div', {class: 'big'}, ult ? num1(ult.kg) : '-', el('small', {}, 'kg')),
    el('p', {class: 'mini'}, c.ritmo ? `Ritmo: ${c.ritmo.pctSemana >= 0 ? 'perdendo' : 'ganhando'} ${num1(Math.abs(c.ritmo.kgSemana))} kg/semana (${num1(Math.abs(c.ritmo.pctSemana))}% do peso)` : 'Ritmo: pesagens insuficientes (precisa de 2+ em 3 semanas).'),
    grafLinha(s.slice(-20).map((p) => ({x: p.d, y: p.kg}))),
    tabela(['Data', 'Peso'], s.slice(-8).reverse().map((p) => [dataCurta(p.d), num1(p.kg) + ' kg'])),
    c.metaKg ? el('p', {class: 'mini'}, `Meta do paciente: ${num1(c.metaKg)} kg`) : null);
}
function vEscudo(c) {
  const sem = c.semanas || [];
  return el('div', {},
    el('div', {class: 'big'}, c.nota == null ? '–' : c.nota, el('small', {}, `de 100 · ${c.faixa || ''}${c.parcial ? ' (parcial)' : ''}`)),
    barras(sem.map((x) => x.nota), sem.map((x) => dataCurta(x.ate)), (v) => v < 60),
    tabela(['Parte', 'Pontos', 'Resumo'], (c.partes || []).map((p) => [p.nome, p.pontos == null ? 'sem dado' : `${p.pontos}/${p.max}`, p.resumo])));
}
function vProteina(c) {
  const dias = c.dias || [];
  return el('div', {},
    el('div', {class: 'big'}, c.mediaSemanaG == null ? '-' : c.mediaSemanaG, el('small', {}, `g/dia na semana · meta ${c.metaG || '-'} g`)),
    barras(dias.slice(-14).map((x) => x.g || null), dias.slice(-14).map((x) => dataCurta(x.d)), (v) => c.metaG && v < c.metaG * 0.7),
    tabela(['Data', 'Proteína', 'Água', 'Refeições'], dias.slice(-7).reverse().map((x) => [dataCurta(x.d), x.g + ' g', x.aguaMl ? (x.aguaMl / 1000).toFixed(1).replace('.', ',') + ' L' : '-', x.refeicoes])));
}
function vTreinos(c) {
  const sem = c.semanas || [];
  const cg = c.carga || {};
  return el('div', {},
    el('div', {class: 'big'}, sem.length ? sem[sem.length - 1].treinos : '-', el('small', {}, 'treinos nos últimos 7 dias')),
    barras(sem.map((x) => x.treinos), sem.map((x) => dataCurta(x.ate)), (v) => v < 2),
    el('p', {class: 'mini'}, cg.n ? `Carga: ${cg.subiu} subiram · ${cg.manteve} mantiveram · ${cg.caiu} caíram (${cg.n} exercícios comparados)` : 'Carga: sem exercícios para comparar ainda.'),
    tabela(['Data', 'Treino', 'Min'], (c.ultimos || []).slice(0, 8).map((x) => [dataCurta(x.d), x.nome + (x.leve ? ' (leve)' : ''), x.minutos || '-'])));
}
function vSintomas(c) {
  return el('div', {},
    (c.maisComuns || []).length ? el('p', {class: 'mini'}, 'Mais comuns: ' + c.maisComuns.map((x) => `${x.nome} (${x.dias} dias)`).join(', ')) : null,
    tabela(['Data', 'Nota do dia (0-10)', 'Sintomas', 'Intestino', 'Obs.'], (c.dias || []).slice(-14).reverse().map((x) => [dataCurta(x.d) + (x.forte ? ' ⚠' : ''), x.nota, (x.sint || []).join(', ') || 'nenhum', x.evacuou == null ? '-' : x.evacuou ? 'evacuou' : 'não evacuou', x.obs || ''])));
}
function vAvaliacao(c) {
  return el('div', {}, tabela(['Data', 'Peso', 'Gordura (faixa)', 'Massa magra', 'Cintura', 'Método'], (c.lista || []).map((a) => [dataCurta(a.d), a.pesoKg ? num1(a.pesoKg) + ' kg' : '-', a.gordura, a.magra || '-', a.cinturaCm ? num1(a.cinturaCm) + ' cm' : '-', a.metodo])),
    el('p', {class: 'mini'}, 'Estimativas; fotos não são compartilhadas.'));
}
function vDoses(c) {
  return el('div', {},
    el('p', {class: 'mini'}, c.aviso || 'Aplicações como o paciente registrou. O TirzaFit não sugere dose.'),
    c.receita ? el('p', {class: 'mini'}, `Receita cadastrada pelo paciente: ${num1(c.receita.doseMg)} mg · ${c.receita.aparelho}${c.receita.medico ? ' · ' + c.receita.medico : ''}`) : null,
    tabela(['Data', 'mg', 'Local'], (c.aplicacoes || []).slice(-12).reverse().map((x) => [dataCurta(x.d), num1(x.mg), x.local || '-'])));
}

// planos (nutricionista = dieta, personal = treino). O paciente aceita antes de entrar no app.
function blocoPlanos(d) {
  const lista = d.planos || [];
  const hist = el('div', {}, lista.length ? tabela(['Enviado', 'Tipo', 'Título', 'Situação'], lista.map((p) => [dataHora(p.criado_em), p.tipo === 'dieta' ? 'Dieta' : 'Treino', p.titulo, STATUS_PLANO[p.status] || p.status])) : el('p', {class: 'sub'}, 'Nenhum plano enviado ainda.'));
  const podeDieta = pro.tipo === 'nutricionista';
  const podeTreino = pro.tipo === 'personal';
  return el('div', {class: 'card'}, el('h3', {}, 'Plano do profissional'), hist,
    podeDieta ? formDieta(d) : podeTreino ? formTreino(d) : el('p', {class: 'mini nao-imprime'}, 'Dieta é enviada pelo nutricionista e treino pelo personal. Receita de remédio é pela Memed (o TirzaFit não sugere remédio nem dose).'));
}
function formDieta(d) {
  const box = el('div', {class: 'nao-imprime mt14'});
  const titulo = el('input', {maxlength: 60, placeholder: 'ex.: Plano alimentar semana 1', id: 'plano-titulo'});
  const obs = el('textarea', {rows: 2, maxlength: 1500, placeholder: 'Observações para o paciente (opcional)', id: 'plano-obs'});
  const refs = el('div', {id: 'plano-refeicoes'});
  const novaRef = (nome, hora, alim) => {
    const n = el('input', {maxlength: 30, value: nome || '', placeholder: 'Café da manhã', class: 'ref-nome'});
    const h = el('input', {type: 'time', value: hora || '12:00', class: 'ref-hora'});
    const a = el('textarea', {rows: 3, maxlength: 1200, class: 'ref-alim', placeholder: 'Um alimento por linha, ex.:\n2 un ovo mexido\n100 g cuscuz\n1 fatia queijo coalho'});
    a.value = alim || '';
    const card = el('div', {class: 'ref'}, el('div', {class: 'linha'}, el('label', {}, 'Refeição', n), el('label', {}, 'Horário', h),
      el('button', {class: 'btn-linha btn-perigo', type: 'button', onclick: () => card.remove()}, 'Tirar')), el('label', {}, 'Alimentos', a));
    refs.append(card);
  };
  novaRef('Café da manhã', '07:00', '');
  novaRef('Almoço', '12:00', '');
  const msg = el('p', {class: 'erro'});
  const enviar = el('button', {class: 'btn', id: 'plano-enviar', onclick: async () => {
    msg.className = 'erro'; msg.textContent = '';
    const lido = TzPlanos.montarDieta([...refs.querySelectorAll('.ref')].map((c) => ({nome: c.querySelector('.ref-nome').value, hora: c.querySelector('.ref-hora').value, alimentos: c.querySelector('.ref-alim').value})));
    if (lido.erro) { msg.textContent = lido.erro; return; }
    if (titulo.value.trim().length < 3) { msg.textContent = 'Dê um título ao plano.'; return; }
    if (!confirm(`Enviar a dieta (${lido.refeicoes.length} refeições) para ${d.nome}? Ela só entra no app se o paciente aceitar.`)) return;
    enviar.disabled = true;
    const r = await rpc('pro_enviar_plano', {p_acomp: d.acomp_id, p_tipo: 'dieta', p_titulo: titulo.value.trim(), p_conteudo: lido, p_obs: obs.value.trim()});
    enviar.disabled = false;
    if (!r.ok) { msg.textContent = msgErro(r); return; }
    abrirAcomp(d.acomp_id);
  }}, 'Enviar dieta para o paciente');
  encher(box, el('h3', {}, 'Enviar dieta'), el('label', {}, 'Título', titulo), refs,
    el('button', {class: 'btn-linha', type: 'button', onclick: () => novaRef('', '15:00', '')}, '+ Refeição'),
    el('label', {class: 'mt14'}, 'Observações', obs), enviar, msg,
    el('p', {class: 'mini'}, 'Aparece no "Minha dieta" do paciente com o selo "do seu nutricionista", depois que ele aceitar. Um novo envio substitui o pendente.'));
  return box;
}
function formTreino(d) {
  const box = el('div', {class: 'nao-imprime mt14'});
  const titulo = el('input', {maxlength: 40, placeholder: 'ex.: Força 3x por semana', id: 'plano-titulo'});
  const obs = el('textarea', {rows: 2, maxlength: 1500, placeholder: 'Observações para o paciente (opcional)', id: 'plano-obs'});
  const ts = el('div', {id: 'plano-treinos'});
  const novoT = (nome, ex) => {
    const n = el('input', {maxlength: 30, value: nome || '', class: 't-nome'});
    const a = el('textarea', {rows: 5, maxlength: 2000, class: 't-ex', placeholder: 'Um exercício por linha: nome, séries x repetições, descanso, carga. Ex.:\nAgachamento livre 3x10 90s 20kg\nRemada com elástico 3x12 60s\nPrancha 3x30s 45s'});
    a.value = ex || '';
    const card = el('div', {class: 'ref'}, el('div', {class: 'linha'}, el('label', {}, 'Treino', n), el('button', {class: 'btn-linha btn-perigo', type: 'button', onclick: () => card.remove()}, 'Tirar')), el('label', {}, 'Exercícios', a));
    ts.append(card);
  };
  novoT('Treino A', '');
  const msg = el('p', {class: 'erro'});
  const enviar = el('button', {class: 'btn', id: 'plano-enviar', onclick: async () => {
    msg.className = 'erro'; msg.textContent = '';
    const lido = TzPlanos.montarTreino(titulo.value, [...ts.querySelectorAll('.ref')].map((c) => ({nome: c.querySelector('.t-nome').value, exercicios: c.querySelector('.t-ex').value})));
    if (lido.erro) { msg.textContent = lido.erro; return; }
    if (titulo.value.trim().length < 3) { msg.textContent = 'Dê um título ao plano.'; return; }
    if (!confirm(`Enviar o treino (${lido.treinos.length} treino(s)) para ${d.nome}? Ele só entra no app se o paciente aceitar.`)) return;
    enviar.disabled = true;
    const r = await rpc('pro_enviar_plano', {p_acomp: d.acomp_id, p_tipo: 'treino', p_titulo: titulo.value.trim(), p_conteudo: lido, p_obs: obs.value.trim()});
    enviar.disabled = false;
    if (!r.ok) { msg.textContent = msgErro(r); return; }
    abrirAcomp(d.acomp_id);
  }}, 'Enviar treino para o paciente');
  encher(box, el('h3', {}, 'Enviar treino'), el('label', {}, 'Título', titulo), ts,
    el('button', {class: 'btn-linha', type: 'button', onclick: () => novoT('Treino ' + String.fromCharCode(65 + ts.children.length), '')}, '+ Treino'),
    el('label', {class: 'mt14'}, 'Observações', obs), enviar, msg,
    el('p', {class: 'mini'}, 'Aparece em "Meus programas" do paciente com o selo "do seu treinador", depois que ele aceitar.'));
  return box;
}
$('voltar-acomp').addEventListener('click', () => aba('acomp'));
$('imprimir').addEventListener('click', () => { if (acompAtual) window.print(); });

// ------------------------------------------------------------------ horários
async function carregarHorarios() {
  const box = $('lista-horarios');
  const de = new Date(Date.now() - 3600000).toISOString();
  const r = await api(`/rest/v1/horarios?select=id,inicio,fim,status&profissional_id=eq.${pro.id}&inicio=gt.${encodeURIComponent(de)}&order=inicio&limit=400`);
  if (!r.ok) { encher(box, el('p', {class: 'erro'}, msgErro(r))); return; }
  const porDia = {};
  (r.json || []).forEach((h) => { const k = h.inicio.slice(0, 10); (porDia[k] = porDia[k] || []).push(h); });
  encher(box, ...Object.entries(porDia).map(([, hs]) => el('div', {class: 'card'},
    el('h3', {}, quando(hs[0].inicio).split(' às ')[0] + ` · ${hs.filter((h) => h.status === 'livre').length} livres`),
    hs.map((h) => el('span', {class: 'hor ' + h.status}, quando(h.inicio).split(' às ')[1] + (h.status === 'reservado' ? ' · reservado' : h.status === 'bloqueado' ? ' · bloqueado' : ''),
      h.status !== 'reservado' ? el('button', {title: h.status === 'livre' ? 'Bloquear' : 'Liberar', onclick: () => trocarHorario(h)}, h.status === 'livre' ? '⏸' : '▶') : null,
      h.status !== 'reservado' ? el('button', {title: 'Apagar', onclick: () => apagarHorario(h)}, '✕') : null)))));
  if (!Object.keys(porDia).length) encher(box, el('p', {class: 'sub'}, 'Nenhum horário aberto.'));
}
async function trocarHorario(h) {
  await api(`/rest/v1/horarios?id=eq.${h.id}`, {method: 'PATCH', body: {status: h.status === 'livre' ? 'bloqueado' : 'livre'}, headers: {Prefer: 'return=minimal'}});
  carregarHorarios();
}
async function apagarHorario(h) {
  await api(`/rest/v1/horarios?id=eq.${h.id}`, {method: 'DELETE'});
  carregarHorarios();
}
$('form-horario').addEventListener('submit', async (e) => {
  e.preventDefault();
  const ini = new Date(`${$('h-dia').value}T${$('h-ini').value}:00`);
  if (!(ini > new Date())) return alert('Escolha um horário no futuro.');
  const fim = new Date(ini.getTime() + (pro.duracao_min || 30) * 60000);
  const r = await api('/rest/v1/horarios', {method: 'POST', body: {profissional_id: pro.id, inicio: ini.toISOString(), fim: fim.toISOString()}, headers: {Prefer: 'return=minimal'}});
  if (!r.ok) alert(r.status === 409 ? 'Esse horário já existe.' : msgErro(r));
  carregarHorarios();
});

// ------------------------------------------------------------------ perfil
function carregarPerfil() {
  $('p-esp').value = pro.especialidade || '';
  $('p-bio').value = pro.bio || '';
  $('p-preco').value = Math.round((pro.preco_centavos || 0) / 100);
  $('p-dur').value = pro.duracao_min || 30;
  $('perfil-ok').textContent = '';
}
$('form-perfil').addEventListener('submit', async (e) => {
  e.preventDefault();
  const body = {especialidade: $('p-esp').value.trim() || null, bio: $('p-bio').value.trim() || null,
    preco_centavos: Math.max(0, Math.round(Number($('p-preco').value) * 100)), duracao_min: Math.max(10, Math.min(180, Number($('p-dur').value) || 30))};
  const r = await api(`/rest/v1/profissionais?id=eq.${pro.id}`, {method: 'PATCH', body, headers: {Prefer: 'return=representation'}});
  if (!r.ok || !r.json || !r.json[0]) { $('perfil-ok').className = 'erro'; $('perfil-ok').textContent = msgErro(r); return; }
  pro = r.json[0];
  $('perfil-ok').className = 'ok'; $('perfil-ok').textContent = 'Salvo.';
});

// ------------------------------------------------------------------ abrir
(function () {
  try { sessao = JSON.parse(sessionStorage.getItem(KEY) || 'null'); } catch (e) { sessao = null; }
  if (sessao) iniciar(); else $('tela-login').hidden = false;
}());
