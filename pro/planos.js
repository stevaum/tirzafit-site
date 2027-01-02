// TirzaFit Pro v1.9: leitura do plano que o profissional digita no painel (dieta e treino) e formatação de números.
// Funciona no navegador (window.TzPlanos) e no node/jest (module.exports). Sem dependências.
// O plano vai para o app do paciente, que só aplica depois de ACEITAR. Nada aqui fala de remédio ou dose.
(function (raiz) {
  'use strict';
  var UNIDADES = ['g', 'un', 'ml', 'colher', 'fatia', 'xícara', 'concha', 'porção'];
  var ALIAS = {gr: 'g', grama: 'g', gramas: 'g', unid: 'un', unidade: 'un', unidades: 'un', ml: 'ml', colheres: 'colher', fatias: 'fatia', xicara: 'xícara', xicaras: 'xícara', 'xícaras': 'xícara', conchas: 'concha', porcao: 'porção', 'porções': 'porção', porcoes: 'porção'};

  function limpa(s, max) {
    return String(s == null ? '' : s).replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
  }
  function num(t) {
    var v = Number(String(t).replace(',', '.'));
    return isFinite(v) ? v : NaN;
  }

  /** "150 g frango grelhado" | "2 un ovo" | "1/2 xícara aveia" | "salada à vontade" -> {nome, qtd, un} */
  function lerAlimento(linha) {
    var s = limpa(linha, 80);
    if (!s) return null;
    var m = s.match(/^(\d{1,4}(?:[.,]\d{1,2})?|\d{1,2}\/\d{1,2})\s*([a-zA-Zçãõáéíóú]+)?\.?\s+(.+)$/i);
    if (!m) return {nome: s.slice(0, 40), qtd: null, un: null};
    var q = m[1].indexOf('/') > 0 ? Number(m[1].split('/')[0]) / Number(m[1].split('/')[1]) : num(m[1]);
    var u = (m[2] || '').toLowerCase();
    u = ALIAS[u] || u;
    var nome = m[3];
    if (u && UNIDADES.indexOf(u) < 0) { nome = m[2] + ' ' + m[3]; u = 'un'; } // "2 ovos cozidos" -> 2 un "ovos cozidos"
    if (!u) u = 'un';
    if (!(q > 0 && q <= 10000)) return {nome: limpa(nome, 40), qtd: null, un: null};
    return {nome: limpa(nome, 40), qtd: Math.round(q * 100) / 100, un: u};
  }

  /** refeicoes = [{nome, hora: "07:30", alimentos: "linha\nlinha"}] -> {refeicoes} ou {erro} */
  function montarDieta(refeicoes) {
    var out = [];
    for (var i = 0; i < (refeicoes || []).length; i++) {
      var r = refeicoes[i];
      var nome = limpa(r.nome, 30);
      var hm = String(r.hora || '').match(/^(\d{1,2}):(\d{2})$/);
      var alim = String(r.alimentos || '').split(/\n+/).map(lerAlimento).filter(Boolean).slice(0, 25);
      if (!nome && !alim.length) continue;
      if (nome.length < 2) return {erro: 'Dê um nome à refeição ' + (i + 1) + '.'};
      if (!hm || Number(hm[1]) > 23 || Number(hm[2]) > 59) return {erro: 'Horário inválido em "' + nome + '".'};
      if (!alim.length) return {erro: 'Coloque pelo menos um alimento em "' + nome + '" (um por linha).'};
      out.push({nome: nome, h: Number(hm[1]), m: Number(hm[2]), alimentos: alim});
    }
    if (!out.length) return {erro: 'Adicione pelo menos uma refeição.'};
    if (out.length > 12) return {erro: 'No máximo 12 refeições.'};
    out.sort(function (a, b) { return a.h * 60 + a.m - (b.h * 60 + b.m); });
    return {refeicoes: out};
  }

  /** "Agachamento livre 3x10 90s 20kg" | "Prancha 3x30s" -> item do programa */
  function lerExercicio(linha) {
    var s = limpa(linha, 120);
    if (!s) return null;
    var sr = s.match(/(\d{1,2})\s*[xX×]\s*(\d{1,4})\s*(s|seg|segundos)?\b/);
    var kg = s.match(/(\d{1,3}(?:[.,]\d{1,2})?)\s*kg\b/i);
    var resto = s;
    if (sr) resto = resto.replace(sr[0], ' ');
    if (kg) resto = resto.replace(kg[0], ' ');
    var descanso = 60;
    var d2 = resto.match(/(?:descanso|desc\.?|pausa)?\s*(\d{1,3})\s*(?:s|seg|segundos)\b/i);
    if (d2) { descanso = Number(d2[1]); resto = resto.replace(d2[0], ' '); }
    var nome = limpa(resto.replace(/\s[-–·]\s*$/, ''), 50);
    if (nome.length < 2 || !/[a-zà-ú]{2}/i.test(nome)) return null;
    var item = {livre: nome, series: sr ? Math.max(1, Math.min(10, Number(sr[1]))) : 3, alvo: sr ? Math.max(1, Math.min(3600, Number(sr[2]))) : 10, descanso: Math.max(0, Math.min(600, descanso))};
    if (sr && sr[3]) item.tipo = 'tempo';
    if (kg && num(kg[1]) > 0) item.kg = Math.min(1000, num(kg[1]));
    return item;
  }

  /** treinos = [{nome: "Treino A", exercicios: "linha\nlinha"}] -> {nome, treinos} ou {erro} */
  function montarTreino(titulo, treinos) {
    var out = [];
    for (var i = 0; i < (treinos || []).length; i++) {
      var t = treinos[i];
      var itens = String(t.exercicios || '').split(/\n+/).map(lerExercicio).filter(Boolean).slice(0, 25);
      if (!itens.length) continue;
      out.push({nome: limpa(t.nome, 30) || 'Treino ' + String.fromCharCode(65 + out.length), itens: itens});
    }
    if (!out.length) return {erro: 'Coloque pelo menos um exercício (um por linha, ex.: "Agachamento 3x10 90s").'};
    if (out.length > 7) return {erro: 'No máximo 7 treinos.'};
    return {nome: limpa(titulo, 40) || 'Treino do profissional', treinos: out};
  }

  var api = {lerAlimento: lerAlimento, montarDieta: montarDieta, lerExercicio: lerExercicio, montarTreino: montarTreino, UNIDADES: UNIDADES};
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else raiz.TzPlanos = api;
}(typeof window !== 'undefined' ? window : this));
