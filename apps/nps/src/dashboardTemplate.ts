// Gerado a partir do relatório que o fluxo n8n enviava (relatorio_nps_dashboard.html).
// Marcadores __XYZ__ são substituídos em dashboard.ts. Não use crases nem "${" aqui.
export const DASHBOARD_TEMPLATE = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Dashboard Interativo de NPS & Avaliações</title>
  <script src="https://cdn.tailwindcss.com"></script>
  <script src="https://cdn.jsdelivr.net/npm/chart.js@4.4.1/dist/chart.umd.min.js"></script>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet">
  <style>
    body { font-family: 'Inter', sans-serif; }
    .custom-scrollbar::-webkit-scrollbar { width: 6px; height: 6px; }
    .custom-scrollbar::-webkit-scrollbar-track { background: #f1f5f9; }
    .custom-scrollbar::-webkit-scrollbar-thumb { background: #cbd5e1; border-radius: 4px; }
  </style>
</head>
<body class="bg-slate-100 text-slate-800 min-h-screen p-3 sm:p-6 lg:p-8">
  <div class="max-w-7xl mx-auto space-y-6">
    
    <!-- Header -->
    <div class="bg-white rounded-2xl shadow-sm border border-slate-200 p-5 sm:p-6 flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4">
      <div>
        <div class="flex items-center gap-2">
          <span class="p-2 bg-indigo-100 text-indigo-700 rounded-lg">
            <svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z"></path></svg>
          </span>
          <h1 class="text-2xl font-bold text-slate-900 tracking-tight">Dashboard de Satisfação & NPS</h1>
        </div>
        <p class="text-xs sm:text-sm text-slate-500 mt-1">Análise dinâmica por tipo de avaliação, evolução temporal e comentários · Gerado em __GERADO_EM__</p>
      </div>

      <!-- Preset de Período com Destaque Visual no Botão Ativo -->
      <div class="flex flex-wrap items-center gap-2 w-full lg:w-auto">
        <span class="text-xs font-semibold text-slate-500 uppercase tracking-wider">Atalhos:</span>
        <button id="btn-preset-15" onclick="setPresetDate(15)" class="preset-btn px-3 py-1.5 text-xs font-semibold rounded-lg border border-indigo-300 bg-indigo-100 text-indigo-800 shadow-sm transition-all">Últimos 15d</button>
        <button id="btn-preset-30" onclick="setPresetDate(30)" class="preset-btn px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 transition-all">Últimos 30d</button>
        <button id="btn-preset-90" onclick="setPresetDate(90)" class="preset-btn px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 transition-all">Últimos 90d</button>
        <button id="btn-preset-0" onclick="setPresetDate(0)" class="preset-btn px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 transition-all">Todo o Período</button>
      </div>
    </div>

    <!-- Painel de Filtros Avançados -->
    <div class="bg-white rounded-2xl shadow-sm border border-slate-200 p-5">
      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        
        <!-- Filtro Curso -->
        <div>
          <label class="block text-xs font-bold text-slate-600 uppercase mb-1.5">Curso</label>
          <select id="filterCurso" onchange="onCursoChange()" class="w-full bg-slate-50 border border-slate-300 text-slate-800 text-sm rounded-lg p-2.5 font-medium focus:ring-2 focus:ring-indigo-500 focus:outline-none">
            <option value="TODOS">Todos os Cursos</option>
          </select>
        </div>

        <!-- Filtro Turma -->
        <div>
          <label class="block text-xs font-bold text-slate-600 uppercase mb-1.5">Turma</label>
          <select id="filterTurma" onchange="applyFilters()" class="w-full bg-slate-50 border border-slate-300 text-slate-800 text-sm rounded-lg p-2.5 font-medium focus:ring-2 focus:ring-indigo-500 focus:outline-none">
            <option value="TODAS">Todas as Turmas</option>
          </select>
        </div>

        <!-- Filtro Pergunta / Tipo de Avaliação -->
        <div>
          <label class="block text-xs font-bold text-slate-600 uppercase mb-1.5">Tipo de Avaliação</label>
          <select id="filterPergunta" onchange="applyFilters()" class="w-full bg-slate-50 border border-slate-300 text-slate-800 text-sm rounded-lg p-2.5 font-medium focus:ring-2 focus:ring-indigo-500 focus:outline-none">
            <!-- Preenchido via JS -->
          </select>
        </div>

        <!-- Data Inicial -->
        <div>
          <label class="block text-xs font-bold text-slate-600 uppercase mb-1.5">Data Inicial</label>
          <input type="date" id="filterDataInicio" value="__DATA_INICIO__" onchange="onManualDateChange()" class="w-full bg-slate-50 border border-slate-300 text-slate-800 text-sm rounded-lg p-2 font-medium focus:ring-2 focus:ring-indigo-500 focus:outline-none">
        </div>

        <!-- Data Final -->
        <div>
          <label class="block text-xs font-bold text-slate-600 uppercase mb-1.5">Data Final</label>
          <input type="date" id="filterDataFim" value="__DATA_FIM__" onchange="onManualDateChange()" class="w-full bg-slate-50 border border-slate-300 text-slate-800 text-sm rounded-lg p-2 font-medium focus:ring-2 focus:ring-indigo-500 focus:outline-none">
        </div>

      </div>
    </div>

    <!-- Cards de Indicadores KPIs -->
    <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
      <div class="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
        <span class="text-xs font-medium text-slate-400 uppercase tracking-wider">Score NPS (Filtro)</span>
        <div class="mt-2 flex items-baseline justify-between">
          <span id="kpiNps" class="text-3xl font-extrabold text-slate-900">0.0</span>
          <span id="kpiNpsBadge" class="px-2.5 py-0.5 text-xs font-bold rounded-full bg-emerald-100 text-emerald-800 border">Excl.</span>
        </div>
      </div>

      <div class="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
        <span class="text-xs font-medium text-slate-400 uppercase tracking-wider">Respostas no Período</span>
        <div class="mt-2 flex items-baseline justify-between">
          <span id="kpiRespostas" class="text-3xl font-extrabold text-slate-900">0</span>
          <span class="px-2 py-0.5 text-xs font-semibold rounded-full bg-blue-100 text-blue-800">Filtradas</span>
        </div>
      </div>

      <div class="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
        <span class="text-xs font-medium text-slate-400 uppercase tracking-wider">Nota Média Geral</span>
        <div class="mt-2 flex items-baseline justify-between">
          <span id="kpiNotaMedia" class="text-3xl font-extrabold text-slate-900">0.0</span>
          <span class="px-2 py-0.5 text-xs font-semibold rounded-full bg-indigo-100 text-indigo-800">Escala 0 a 10</span>
        </div>
      </div>

      <div class="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
        <span class="text-xs font-medium text-slate-400 uppercase tracking-wider">Comentários Registrados</span>
        <div class="mt-2 flex items-baseline justify-between">
          <span id="kpiComentarios" class="text-3xl font-extrabold text-slate-900">0</span>
          <span class="px-2 py-0.5 text-xs font-semibold rounded-full bg-amber-100 text-amber-800">Qualitativo</span>
        </div>
      </div>
    </div>

    <!-- Seção de Gráficos -->
    <div class="grid grid-cols-1 lg:grid-cols-3 gap-6">
      
      <!-- Gráfico 1: Evolução do Score NPS ao Longo do Tempo -->
      <div class="lg:col-span-2 bg-white rounded-2xl shadow-sm border border-slate-200 p-5 flex flex-col justify-between">
        <div class="flex justify-between items-center mb-4">
          <div>
            <h2 class="text-base font-bold text-slate-800">Evolução do NPS (-100 a +100)</h2>
            <p class="text-xs text-slate-500">Acompanhamento temporal do score de satisfação</p>
          </div>
          <select id="chartGroupMode" onchange="updateChart()" class="text-xs bg-slate-50 border border-slate-200 rounded-lg p-1.5 font-medium text-slate-600">
            <option value="semana">Agrupar por Semana</option>
            <option value="mes">Agrupar por Mês</option>
            <option value="dia">Agrupar por Dia</option>
          </select>
        </div>
        <div class="relative h-72 w-full">
          <canvas id="npsChart"></canvas>
        </div>
      </div>

      <!-- Gráfico 2: Distribuição de Pontuação (Promotores, Neutros, Detratores) -->
      <div class="bg-white rounded-2xl shadow-sm border border-slate-200 p-5 flex flex-col justify-between">
        <div>
          <h2 class="text-base font-bold text-slate-800">Distribuição do NPS</h2>
          <p class="text-xs text-slate-500 mb-4">Proporção de Promotores, Passivos e Detratores</p>
        </div>
        <div class="relative h-60 w-full flex items-center justify-center">
          <canvas id="npsDonutChart"></canvas>
        </div>
        <div id="donutLegend" class="mt-2 flex justify-around text-center text-xs font-semibold">
          <!-- preenchido via JS -->
        </div>
      </div>

    </div>

    <!-- Tabela 1: Resumo NPS por Turma -->
    <div class="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
      <div class="p-5 border-b border-slate-200 bg-slate-50/50 flex justify-between items-center">
        <div>
          <h2 class="text-lg font-bold text-slate-800">Desempenho por Turma no Período</h2>
          <p class="text-xs text-slate-500 mt-0.5">Resumo consolidado do NPS e volume de respostas por turma</p>
        </div>
        <span id="countTurmasVisiveis" class="text-xs font-semibold text-slate-500 bg-slate-100 px-2.5 py-1 rounded-md border">
          0 turmas
        </span>
      </div>
      <div class="overflow-x-auto custom-scrollbar max-h-96">
        <table class="w-full text-left border-collapse">
          <thead class="sticky top-0 bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-500 uppercase tracking-wider z-10">
            <tr>
              <th class="py-3 px-4">Curso</th>
              <th class="py-3 px-4">Turma</th>
              <th class="py-3 px-4 text-center">Respostas no Período</th>
              <th class="py-3 px-4 text-center">Nota Média (0-10)</th>
              <th class="py-3 px-4 text-center">Score NPS (-100 a +100)</th>
            </tr>
          </thead>
          <tbody id="tbodyTurmas">
            <!-- Preenchido via JS -->
          </tbody>
        </table>
      </div>
    </div>

    <!-- Tabela 2: Comentários e Avaliações Detalhadas -->
    <div class="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
      <div class="p-5 border-b border-slate-200 bg-slate-50/50 flex justify-between items-center">
        <div>
          <h2 class="text-lg font-bold text-slate-800">Comentários e Avaliações Detalhadas</h2>
          <p class="text-xs text-slate-500 mt-0.5">Feedbacks individuais ordenados do mais recente ao mais antigo</p>
        </div>
        <span id="countComentariosVisiveis" class="text-xs font-semibold text-slate-500 bg-slate-100 px-2.5 py-1 rounded-md border">
          0 avaliações
        </span>
      </div>
      <div class="overflow-x-auto custom-scrollbar max-h-[500px]">
        <table class="w-full text-left border-collapse">
          <thead class="sticky top-0 bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-500 uppercase tracking-wider z-10">
            <tr>
              <th class="py-3 px-4">Data/Hora (dd/MM/yyyy) (↓)</th>
              <th class="py-3 px-4">Curso (Turma)</th>
              <th class="py-3 px-4">Nome da Live</th>
              <th class="py-3 px-4 text-center">Nota Média</th>
              <th class="py-3 px-4">Comentário</th>
              <th class="py-3 px-4">Contato Coordenação</th>
            </tr>
          </thead>
          <tbody id="tbodyComentarios">
            <!-- Preenchido via JS -->
          </tbody>
        </table>
      </div>
    </div>

  </div>

  <!-- Injeção dos dados e Lógica JS -->
  <script>
    // Dataset Completo Embutido
    const ALL_DATA = __ALL_DATA__;
    const ALL_CURSOS = __ALL_CURSOS__;
    const ALL_TURMAS = __ALL_TURMAS__;
    const ALL_PERGUNTAS = __ALL_PERGUNTAS__;
    const MAX_TIMESTAMP = __MAX_TIMESTAMP__;

    let chartNpsInstance = null;
    let chartDonutInstance = null;

    // Escapa texto vindo do formulário antes de ir para innerHTML
    function esc(v) {
      return String(v == null ? '' : v)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;')
        .split(String.fromCharCode(10)).join('<br>');
    }

    // Helper de formatação de data dd/MM/yyyy
    function formatDateBR(dateObj) {
      if (!dateObj || isNaN(dateObj.getTime())) return "";
      const dd = String(dateObj.getDate()).padStart(2, '0');
      const mm = String(dateObj.getMonth() + 1).padStart(2, '0');
      const yyyy = dateObj.getFullYear();
      return dd + '/' + mm + '/' + yyyy;
    }

    // Inicialização da Página
    document.addEventListener('DOMContentLoaded', function() {
      populateCursoDropdown();
      populateTurmaDropdown();
      populatePerguntaDropdown();
      updatePresetButtons(15);
      applyFilters();
    });

    function updatePresetButtons(activeDias) {
      const presets = [15, 30, 90, 0];
      presets.forEach(function(d) {
        const btn = document.getElementById('btn-preset-' + d);
        if (!btn) return;
        if (d === activeDias) {
          btn.className = 'preset-btn px-3 py-1.5 text-xs font-bold rounded-lg border border-indigo-300 bg-indigo-100 text-indigo-800 shadow-sm transition-all';
        } else {
          btn.className = 'preset-btn px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 transition-all';
        }
      });
    }

    function onManualDateChange() {
      updatePresetButtons(null);
      applyFilters();
    }

    function populateCursoDropdown() {
      const selectCurso = document.getElementById('filterCurso');
      selectCurso.innerHTML = '<option value="TODOS">Todos os Cursos (' + ALL_CURSOS.length + ')</option>';
      ALL_CURSOS.forEach(function(c) {
        const opt = document.createElement('option');
        opt.value = c;
        opt.textContent = c;
        selectCurso.appendChild(opt);
      });
    }

    function onCursoChange() {
      populateTurmaDropdown();
      applyFilters();
    }

    function populateTurmaDropdown() {
      const cursoSel = document.getElementById('filterCurso').value;
      const selectTurma = document.getElementById('filterTurma');
      selectTurma.innerHTML = '<option value="TODAS">Todas as Turmas</option>';

      const turmasFiltradas = ALL_TURMAS.filter(function(t) {
        return cursoSel === 'TODOS' || t.curso === cursoSel;
      });

      turmasFiltradas.forEach(function(t) {
        const opt = document.createElement('option');
        opt.value = t.turma;
        opt.textContent = t.turma + ' (' + t.curso + ')';
        selectTurma.appendChild(opt);
      });
    }

    function populatePerguntaDropdown() {
      const selectPergunta = document.getElementById('filterPergunta');
      selectPergunta.innerHTML = '<option value="TODAS">Média de Todas (Visão Geral)</option>';
      ALL_PERGUNTAS.forEach(function(p, idx) {
        const opt = document.createElement('option');
        opt.value = String(idx);
        opt.textContent = (idx + 1) + '. ' + p;
        selectPergunta.appendChild(opt);
      });
    }

    function setPresetDate(dias) {
      updatePresetButtons(dias);

      const inputFim = document.getElementById('filterDataFim');
      const inputInicio = document.getElementById('filterDataInicio');

      const maxDateObj = new Date(MAX_TIMESTAMP);
      inputFim.value = formatDateInput(maxDateObj);

      if (dias === 0) {
        const minTime = ALL_DATA.length > 0 ? ALL_DATA[ALL_DATA.length - 1].timestamp : MAX_TIMESTAMP;
        inputInicio.value = formatDateInput(new Date(minTime));
      } else {
        const minDateObj = new Date(MAX_TIMESTAMP - (dias * 24 * 60 * 60 * 1000));
        inputInicio.value = formatDateInput(minDateObj);
      }

      applyFilters();
    }

    function formatDateInput(dateObj) {
      const yyyy = dateObj.getFullYear();
      const mm = String(dateObj.getMonth() + 1).padStart(2, '0');
      const dd = String(dateObj.getDate()).padStart(2, '0');
      return yyyy + '-' + mm + '-' + dd;
    }

    function getNotasForItem(item, perguntaSel) {
      if (perguntaSel === 'TODAS') {
        return item.notas.filter(function(n) { return n !== null && !isNaN(n); });
      } else {
        const idx = Number(perguntaSel);
        if (idx >= 0 && idx < item.notas.length && item.notas[idx] !== null && !isNaN(item.notas[idx])) {
          return [item.notas[idx]];
        }
        return [];
      }
    }

    function calcularNPS(notas) {
      const valid = notas.filter(function(n) { return n !== null && !isNaN(n); });
      if (valid.length === 0) return { nps: 0, promotores: 0, passivos: 0, detratores: 0, total: 0 };
      
      let p = 0, d = 0, pass = 0;
      valid.forEach(function(n) {
        if (n >= 9) p++;
        else if (n <= 6) d++;
        else pass++;
      });

      const nps = ((p - d) / valid.length) * 100;
      return {
        nps: Number(nps.toFixed(1)),
        promotores: p,
        passivos: pass,
        detratores: d,
        total: valid.length
      };
    }

    function applyFilters() {
      const cursoSel = document.getElementById('filterCurso').value;
      const turmaSel = document.getElementById('filterTurma').value;
      const perguntaSel = document.getElementById('filterPergunta').value;
      const inicioStr = document.getElementById('filterDataInicio').value;
      const fimStr = document.getElementById('filterDataFim').value;

      const timeInicio = inicioStr ? new Date(inicioStr + 'T00:00:00').getTime() : 0;
      const timeFim = fimStr ? new Date(fimStr + 'T23:59:59').getTime() : Infinity;

      // Filtrar dataset por curso, turma e período
      const filteredData = ALL_DATA.filter(function(item) {
        if (cursoSel !== 'TODOS' && item.curso !== cursoSel) return false;
        if (turmaSel !== 'TODAS' && item.turma !== turmaSel) return false;
        if (item.timestamp < timeInicio || item.timestamp > timeFim) return false;
        return true;
      });

      // Recalcular KPIs Gerais com base no tipo de avaliação/pergunta selecionada
      const allNotasInPeriod = [];
      let countComentarios = 0;

      filteredData.forEach(function(item) {
        const notasItem = getNotasForItem(item, perguntaSel);
        notasItem.forEach(function(n) { allNotasInPeriod.push(n); });
        if (item.comentario && item.comentario.length > 1) countComentarios++;
      });

      const npsInfo = calcularNPS(allNotasInPeriod);
      const avgMediaNota = allNotasInPeriod.length > 0
        ? (allNotasInPeriod.reduce(function(a, b) { return a + b; }, 0) / allNotasInPeriod.length).toFixed(1)
        : "0.0";

      // Atualizar interface KPIs (NPS exibido como VALOR numérico pura sem %)
      document.getElementById('kpiNps').innerText = npsInfo.nps;
      document.getElementById('kpiRespostas').innerText = filteredData.length;
      document.getElementById('kpiNotaMedia').innerText = avgMediaNota;
      document.getElementById('kpiComentarios').innerText = countComentarios;

      const badgeEl = document.getElementById('kpiNpsBadge');
      if (npsInfo.nps >= 75) {
        badgeEl.className = 'px-2.5 py-0.5 text-xs font-bold rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300';
        badgeEl.innerText = 'Excelente';
      } else if (npsInfo.nps >= 50) {
        badgeEl.className = 'px-2.5 py-0.5 text-xs font-bold rounded-full bg-blue-100 text-blue-800 border border-blue-300';
        badgeEl.innerText = 'Muito Bom';
      } else if (npsInfo.nps >= 0) {
        badgeEl.className = 'px-2.5 py-0.5 text-xs font-bold rounded-full bg-amber-100 text-amber-800 border border-amber-300';
        badgeEl.innerText = 'Razoável';
      } else {
        badgeEl.className = 'px-2.5 py-0.5 text-xs font-bold rounded-full bg-rose-100 text-rose-800 border border-rose-300';
        badgeEl.innerText = 'Crítico';
      }

      // Atualizar Tabela de Turmas
      renderTurmasTable(filteredData, perguntaSel);

      // Atualizar Tabela de Comentários
      renderComentariosTable(filteredData, perguntaSel);

      // Atualizar Gráficos
      updateCharts(filteredData, npsInfo, perguntaSel);
    }

    function renderTurmasTable(filteredData, perguntaSel) {
      const tbody = document.getElementById('tbodyTurmas');
      const countEl = document.getElementById('countTurmasVisiveis');

      // Agrupar por Turma
      const turmasMap = {};
      filteredData.forEach(function(item) {
        const key = item.curso + '___' + item.turma;
        if (!turmasMap[key]) {
          turmasMap[key] = { curso: item.curso, turma: item.turma, items: [] };
        }
        turmasMap[key].items.push(item);
      });

      const turmasList = Object.values(turmasMap).map(function(t) {
        const notasTurma = [];
        t.items.forEach(function(i) {
          const notasItem = getNotasForItem(i, perguntaSel);
          notasItem.forEach(function(n) { notasTurma.push(n); });
        });
        const npsTurma = calcularNPS(notasTurma).nps;
        const mediaTurma = notasTurma.length > 0
          ? (notasTurma.reduce(function(a,b){ return a + b; }, 0) / notasTurma.length).toFixed(1)
          : "0.0";
        return {
          curso: t.curso,
          turma: t.turma,
          count: t.items.length,
          mediaNota: mediaTurma,
          nps: npsTurma
        };
      });

      turmasList.sort(function(a, b) { return b.nps - a.nps; });

      countEl.innerText = turmasList.length + ' turmas no período';

      if (turmasList.length === 0) {
        tbody.innerHTML = '<tr><td colspan="5" class="py-6 text-center text-slate-400">Nenhuma turma encontrada para o filtro selecionado</td></tr>';
        return;
      }

      let rowsHtml = '';
      turmasList.forEach(function(t) {
        let badgeClass = 'bg-rose-100 text-rose-800 border-rose-300';
        if (t.nps >= 75) badgeClass = 'bg-emerald-100 text-emerald-800 border-emerald-300';
        else if (t.nps >= 50) badgeClass = 'bg-blue-100 text-blue-800 border-blue-300';
        else if (t.nps >= 0) badgeClass = 'bg-amber-100 text-amber-800 border-amber-300';

        rowsHtml += '<tr class="hover:bg-slate-50 transition-colors border-b border-slate-100">' +
          '<td class="py-3 px-4 text-sm font-semibold text-slate-800">' + esc(t.curso) + '</td>' +
          '<td class="py-3 px-4 text-sm font-mono text-indigo-600 font-bold">' + esc(t.turma) + '</td>' +
          '<td class="py-3 px-4 text-sm text-center text-slate-600 font-medium">' + t.count + '</td>' +
          '<td class="py-3 px-4 text-sm text-center text-slate-700 font-bold">' + t.mediaNota + '</td>' +
          '<td class="py-3 px-4 text-center">' +
            '<span class="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold border ' + badgeClass + '">' +
              t.nps +
            '</span>' +
          '</td>' +
        '</tr>';
      });

      tbody.innerHTML = rowsHtml;
    }

    function renderComentariosTable(filteredData, perguntaSel) {
      const tbody = document.getElementById('tbodyComentarios');
      const countEl = document.getElementById('countComentariosVisiveis');

      countEl.innerText = filteredData.length + ' avaliações no período';

      if (filteredData.length === 0) {
        tbody.innerHTML = '<tr><td colspan="6" class="py-6 text-center text-slate-400">Nenhum comentário/avaliação encontrado para este período</td></tr>';
        return;
      }

      let rowsHtml = '';
      filteredData.forEach(function(item) {
        let displayNota = item.mediaNota;
        if (perguntaSel !== 'TODAS') {
          const idx = Number(perguntaSel);
          displayNota = (idx >= 0 && idx < item.notas.length && item.notas[idx] !== null) ? item.notas[idx] : '-';
        }

        let notaBadge = (displayNota !== '-' && displayNota >= 9) ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
          : (displayNota !== '-' && displayNota >= 7) ? 'bg-blue-50 text-blue-700 border-blue-200'
          : 'bg-rose-50 text-rose-700 border-rose-200';

        let comentarioText = item.comentario ? esc(item.comentario) : '<span class="text-slate-300 italic">Sem comentário</span>';
        let contato = item.contatoCoordenacao ? esc(item.contatoCoordenacao) : '-';

        rowsHtml += '<tr class="hover:bg-slate-50 transition-colors border-b border-slate-100">' +
          '<td class="py-3 px-4 text-xs font-semibold text-indigo-600 whitespace-nowrap">' + esc(item.dataFormatted) + '</td>' +
          '<td class="py-3 px-4 text-xs font-medium text-slate-700">' + esc(item.curso) + ' <span class="text-indigo-600 font-mono">(' + esc(item.turma) + ')</span></td>' +
          '<td class="py-3 px-4 text-xs text-slate-800 font-medium">' + esc(item.live) + '</td>' +
          '<td class="py-3 px-4 text-center">' +
            '<span class="inline-block px-2 py-0.5 rounded text-xs font-bold border ' + notaBadge + '">' +
              displayNota +
            '</span>' +
          '</td>' +
          '<td class="py-3 px-4 text-xs text-slate-700 leading-relaxed max-w-md">' + comentarioText + '</td>' +
          '<td class="py-3 px-4 text-xs text-slate-500">' + contato + '</td>' +
        '</tr>';
      });

      tbody.innerHTML = rowsHtml;
    }

    function updateCharts(filteredData, npsInfo, perguntaSel) {
      updateEvolucaoChart(filteredData, perguntaSel);
      updateDonutChart(npsInfo);
    }

    function updateChart() {
      const cursoSel = document.getElementById('filterCurso').value;
      const turmaSel = document.getElementById('filterTurma').value;
      const perguntaSel = document.getElementById('filterPergunta').value;
      const inicioStr = document.getElementById('filterDataInicio').value;
      const fimStr = document.getElementById('filterDataFim').value;

      const timeInicio = inicioStr ? new Date(inicioStr + 'T00:00:00').getTime() : 0;
      const timeFim = fimStr ? new Date(fimStr + 'T23:59:59').getTime() : Infinity;

      const filteredData = ALL_DATA.filter(function(item) {
        if (cursoSel !== 'TODOS' && item.curso !== cursoSel) return false;
        if (turmaSel !== 'TODAS' && item.turma !== turmaSel) return false;
        if (item.timestamp < timeInicio || item.timestamp > timeFim) return false;
        return true;
      });

      updateEvolucaoChart(filteredData, perguntaSel);
    }

    function updateEvolucaoChart(filteredData, perguntaSel) {
      const mode = document.getElementById('chartGroupMode').value;

      const groups = {};

      filteredData.forEach(function(item) {
        const dt = new Date(item.timestamp);
        let key = '';

        if (mode === 'dia') {
          key = formatDateBR(dt);
        } else if (mode === 'mes') {
          key = String(dt.getMonth() + 1).padStart(2, '0') + '/' + dt.getFullYear();
        } else {
          const first = dt.getDate() - dt.getDay();
          const sunday = new Date(dt.setDate(first));
          key = 'Sem. ' + formatDateBR(sunday);
        }

        if (!groups[key]) groups[key] = { key: key, notas: [], timestamp: item.timestamp };
        const notasItem = getNotasForItem(item, perguntaSel);
        notasItem.forEach(function(n) { groups[key].notas.push(n); });
      });

      const sortedGroups = Object.values(groups).sort(function(a, b) { return a.timestamp - b.timestamp; });

      const labels = sortedGroups.map(function(g) { return g.key; });
      const npsValues = sortedGroups.map(function(g) { return calcularNPS(g.notas).nps; });

      const ctx = document.getElementById('npsChart').getContext('2d');

      if (chartNpsInstance) {
        chartNpsInstance.destroy();
      }

      chartNpsInstance = new Chart(ctx, {
        type: 'line',
        data: {
          labels: labels,
          datasets: [{
            label: 'Score NPS',
            data: npsValues,
            borderColor: '#4f46e5',
            backgroundColor: 'rgba(79, 70, 229, 0.1)',
            borderWidth: 3,
            fill: true,
            tension: 0.3,
            pointBackgroundColor: '#4f46e5',
            pointRadius: 4,
            pointHoverRadius: 6
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { display: false },
            tooltip: {
              callbacks: {
                label: function(ctx) { return 'Score NPS: ' + ctx.raw; }
              }
            }
          },
          scales: {
            y: {
              min: -100,
              max: 100,
              grid: { color: '#f1f5f9' },
              ticks: { callback: function(v) { return v; } }
            },
            x: {
              grid: { display: false }
            }
          }
        }
      });
    }

    function updateDonutChart(npsInfo) {
      const ctx = document.getElementById('npsDonutChart').getContext('2d');
      const legendEl = document.getElementById('donutLegend');

      if (chartDonutInstance) {
        chartDonutInstance.destroy();
      }

      const total = npsInfo.promotores + npsInfo.passivos + npsInfo.detratores;
      const pctP = total > 0 ? ((npsInfo.promotores / total) * 100).toFixed(0) : 0;
      const pctPass = total > 0 ? ((npsInfo.passivos / total) * 100).toFixed(0) : 0;
      const pctD = total > 0 ? ((npsInfo.detratores / total) * 100).toFixed(0) : 0;

      legendEl.innerHTML = 
        '<div><span class="inline-block w-3 h-3 rounded-full bg-emerald-500 mr-1"></span><span class="text-slate-700">Promotores (' + pctP + '%)</span></div>' +
        '<div><span class="inline-block w-3 h-3 rounded-full bg-amber-400 mr-1"></span><span class="text-slate-700">Passivos (' + pctPass + '%)</span></div>' +
        '<div><span class="inline-block w-3 h-3 rounded-full bg-rose-500 mr-1"></span><span class="text-slate-700">Detratores (' + pctD + '%)</span></div>';

      chartDonutInstance = new Chart(ctx, {
        type: 'doughnut',
        data: {
          labels: ['Promotores (9-10)', 'Passivos (7-8)', 'Detratores (0-6)'],
          datasets: [{
            data: [npsInfo.promotores, npsInfo.passivos, npsInfo.detratores],
            backgroundColor: ['#10b981', '#fbbf24', '#f43f5e'],
            borderWidth: 2,
            borderColor: '#ffffff'
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { display: false }
          },
          cutout: '70%'
        }
      });
    }
  </script>
</body>
</html>`;
