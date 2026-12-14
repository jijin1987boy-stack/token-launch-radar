// Token Launch Radar dashboard.
//
// A static, offline page: data.js (written by main.ts) puts the ranked
// rows on window.BOARD, and this script renders them into the single
// <main id="board"> element index.html provides. No network, no
// framework, no build step, so the folder works from disk exactly as it
// works hosted.
//
// Three views share the page:
//   1. the board: every pre-token protocol ranked by implied value
//   2. a detail panel for the selected protocol, with the model
//      breakdown and its farm plan
//   3. filters: free-text search plus category and chain dropdowns
//
// State lives in the URL hash (#slug) so a detail view can be linked,
// and in plain variables for the filters. Rendering is string building
// with every interpolated value escaped, because protocol names come
// from an external snapshot and must never become markup.

(function () {
  'use strict';

  var rows = Array.isArray(window.BOARD) ? window.BOARD.slice() : [];
  var root = document.getElementById('board');

  var state = {
    query: '',
    category: 'all',
    chain: 'all',
    selected: null,
    sortKey: 'rank',
    sortDir: 1,
  };

  function esc(value) {
    return String(value === null || value === undefined ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function money(value) {
    if (value === null || value === undefined || !isFinite(value)) return '—';
    var abs = Math.abs(value);
    if (abs >= 1e9) return '$' + (value / 1e9).toFixed(2) + 'B';
    if (abs >= 1e6) return '$' + (value / 1e6).toFixed(1) + 'M';
    if (abs >= 1e3) return '$' + (value / 1e3).toFixed(1) + 'K';
    return '$' + Math.round(value).toLocaleString('en-US');
  }

  function pct(value) {
    if (value === null || value === undefined || !isFinite(value)) return '—';
    var sign = value > 0 ? '+' : '';
    return sign + value.toFixed(1) + '%';
  }

  function uniqueValues(key) {
    var seen = {};
    var out = [];
    rows.forEach(function (row) {
      var values = key === 'chains' ? row.chains || [] : [row[key]];
      values.forEach(function (value) {
        if (value && !seen[value]) {
          seen[value] = true;
          out.push(value);
        }
      });
    });
    return out.sort(function (a, b) {
      return a.localeCompare(b);
    });
  }

  function filtered() {
    var q = state.query.trim().toLowerCase();
    var list = rows.filter(function (row) {
      if (state.category !== 'all' && row.category !== state.category) {
        return false;
      }
      if (state.chain !== 'all' && (row.chains || []).indexOf(state.chain) === -1) {
        return false;
      }
      if (q) {
        var haystack = (row.name + ' ' + row.slug + ' ' + row.category)
          .toLowerCase();
        if (haystack.indexOf(q) === -1) return false;
      }
      return true;
    });
    var key = state.sortKey;
    list.sort(function (a, b) {
      var av = a[key];
      var bv = b[key];
      if (typeof av === 'string') {
        return av.localeCompare(String(bv)) * state.sortDir;
      }
      return ((av || 0) - (bv || 0)) * state.sortDir;
    });
    return list;
  }

  function headerHtml() {
    var total = rows.reduce(function (sum, row) {
      return sum + (row.implied_value_usd || 0);
    }, 0);
    return (
      '<header class="masthead">' +
      '<p class="kicker">make.fun · token-radar-01</p>' +
      '<h1>Token Launch Radar</h1>' +
      '<p class="lede">Pre-token protocols ranked by what a token ' +
      'launch would be worth, modelled from TVL, category, chain ' +
      'breadth, growth and maturity. ' +
      rows.length +
      ' protocols, ' +
      money(total) +
      ' of combined implied value.</p>' +
      '</header>'
    );
  }

  function optionsHtml(values, current, allLabel) {
    var html = '<option value="all">' + esc(allLabel) + '</option>';
    values.forEach(function (value) {
      html +=
        '<option value="' +
        esc(value) +
        '"' +
        (value === current ? ' selected' : '') +
        '>' +
        esc(value) +
        '</option>';
    });
    return html;
  }

  function controlsHtml(count) {
    return (
      '<section class="controls" aria-label="Filters">' +
      '<label>Search<input id="f-query" type="search" ' +
      'placeholder="Name, slug or category" value="' +
      esc(state.query) +
      '"></label>' +
      '<label>Category<select id="f-category">' +
      optionsHtml(uniqueValues('category'), state.category, 'All categories') +
      '</select></label>' +
      '<label>Chain<select id="f-chain">' +
      optionsHtml(uniqueValues('chains'), state.chain, 'All chains') +
      '</select></label>' +
      '<p class="count">' +
      count +
      ' of ' +
      rows.length +
      ' shown</p>' +
      '</section>'
    );
  }

  function sortMark(key) {
    if (state.sortKey !== key) return '';
    return state.sortDir === 1 ? ' ↑' : ' ↓';
  }

  function tableHtml(list) {
    if (list.length === 0) {
      return '<p class="empty">No protocol matches those filters.</p>';
    }
    var html =
      '<div class="table-wrap"><table><thead><tr>' +
      '<th><button data-sort="rank">Rank' + sortMark('rank') + '</button></th>' +
      '<th><button data-sort="name">Protocol' + sortMark('name') + '</button></th>' +
      '<th>Category</th><th>Chains</th>' +
      '<th class="num"><button data-sort="tvl_usd">TVL' + sortMark('tvl_usd') + '</button></th>' +
      '<th class="num"><button data-sort="change_7d">7d' + sortMark('change_7d') + '</button></th>' +
      '<th class="num"><button data-sort="implied_value_usd">Implied value' +
      sortMark('implied_value_usd') +
      '</button></th>' +
      '</tr></thead><tbody>';
    list.forEach(function (row) {
      var active = state.selected === row.slug ? ' class="active"' : '';
      var changeClass =
        row.change_7d === null ? '' : row.change_7d >= 0 ? ' up' : ' down';
      html +=
        '<tr' +
        active +
        ' data-slug="' +
        esc(row.slug) +
        '" tabindex="0">' +
        '<td>' + row.rank + '</td>' +
        '<td class="name">' + esc(row.name) + '</td>' +
        '<td>' + esc(row.category) + '</td>' +
        '<td class="chains">' + esc((row.chains || []).slice(0, 3).join(', ')) +
        ((row.chains || []).length > 3
          ? ' +' + (row.chains.length - 3)
          : '') +
        '</td>' +
        '<td class="num">' + money(row.tvl_usd) + '</td>' +
        '<td class="num' + changeClass + '">' + pct(row.change_7d) + '</td>' +
        '<td class="num strong">' + money(row.implied_value_usd) + '</td>' +
        '</tr>';
    });
    return html + '</tbody></table></div>';
  }

  function detailHtml(row) {
    if (!row) {
      return (
        '<aside class="detail placeholder">' +
        '<h2>Pick a protocol</h2>' +
        '<p>Select any row to see how its implied value is built and ' +
        'the steps to farm a possible launch.</p></aside>'
      );
    }
    var m = row.model || {};
    var steps = (row.farm_steps || [])
      .map(function (step) {
        return '<li>' + esc(step) + '</li>';
      })
      .join('');
    return (
      '<aside class="detail" aria-label="Protocol detail">' +
      '<p class="kicker">#' + row.rank + ' · ' + esc(row.category) + '</p>' +
      '<h2>' + esc(row.name) + '</h2>' +
      '<p class="slug">' + esc(row.slug) + ' · ' + esc(row.token_status) + '</p>' +
      '<dl class="facts">' +
      '<div><dt>Implied value</dt><dd>' + money(row.implied_value_usd) + '</dd></div>' +
      '<div><dt>TVL</dt><dd>' + money(row.tvl_usd) + '</dd></div>' +
      '<div><dt>7-day change</dt><dd>' + pct(row.change_7d) + '</dd></div>' +
      '<div><dt>Chains</dt><dd>' + esc((row.chains || []).join(', ')) + '</dd></div>' +
      '<div><dt>Listed</dt><dd>' + esc(row.listed_at || '—') +
      (row.age_days === null ? '' : ' (' + row.age_days + ' days)') +
      '</dd></div>' +
      '</dl>' +
      '<h3>How the model gets there</h3>' +
      '<dl class="facts model">' +
      '<div><dt>Category multiple</dt><dd>' + esc(m.base_multiple) + '×</dd></div>' +
      '<div><dt>Chain breadth</dt><dd>' + esc(m.chain_multiplier) + '×</dd></div>' +
      '<div><dt>Growth</dt><dd>' + esc(m.growth_multiplier) + '×</dd></div>' +
      '<div><dt>Maturity</dt><dd>' + esc(m.maturity_multiplier) + '×</dd></div>' +
      '</dl>' +
      '<p class="formula">TVL × category × chains × growth × maturity ' +
      '= implied launch value. No protocol is special-cased.</p>' +
      '<h3>Farm plan</h3><ol class="steps">' + steps + '</ol>' +
      '</aside>'
    );
  }

  function selectedRow() {
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].slug === state.selected) return rows[i];
    }
    return null;
  }

  function render() {
    var list = filtered();
    root.innerHTML =
      headerHtml() +
      controlsHtml(list.length) +
      '<div class="layout">' +
      tableHtml(list) +
      detailHtml(selectedRow()) +
      '</div>' +
      '<footer><p>Model radar-2-category-chain over the sealed ' +
      'DefiLlama snapshot. Implied values are estimates for ranking, ' +
      'not prices; farming carries smart-contract and market risk.</p>' +
      '</footer>';
    root.setAttribute('aria-busy', 'false');
    bind();
  }

  function select(slug) {
    state.selected = slug;
    if (slug) {
      history.replaceState(null, '', '#' + encodeURIComponent(slug));
    }
    render();
  }

  function bind() {
    var query = document.getElementById('f-query');
    var category = document.getElementById('f-category');
    var chain = document.getElementById('f-chain');
    if (query) {
      query.addEventListener('input', function () {
        state.query = query.value;
        var pos = query.selectionStart;
        render();
        var again = document.getElementById('f-query');
        if (again) {
          again.focus();
          again.setSelectionRange(pos, pos);
        }
      });
    }
    if (category) {
      category.addEventListener('change', function () {
        state.category = category.value;
        render();
      });
    }
    if (chain) {
      chain.addEventListener('change', function () {
        state.chain = chain.value;
        render();
      });
    }
    root.querySelectorAll('tr[data-slug]').forEach(function (tr) {
      tr.addEventListener('click', function () {
        select(tr.getAttribute('data-slug'));
      });
      tr.addEventListener('keydown', function (event) {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          select(tr.getAttribute('data-slug'));
        }
      });
    });
    root.querySelectorAll('button[data-sort]').forEach(function (button) {
      button.addEventListener('click', function () {
        var key = button.getAttribute('data-sort');
        if (state.sortKey === key) {
          state.sortDir = -state.sortDir;
        } else {
          state.sortKey = key;
          state.sortDir = key === 'name' || key === 'rank' ? 1 : -1;
        }
        render();
      });
    });
  }

  function fromHash() {
    var slug = decodeURIComponent(location.hash.replace(/^#/, ''));
    if (slug && rows.some(function (row) { return row.slug === slug; })) {
      state.selected = slug;
    }
  }

  if (!root) return;
  if (rows.length === 0) {
    root.innerHTML =
      '<p class="empty">No board data loaded. Run main.ts to write ' +
      'data.js next to this dashboard.</p>';
    root.setAttribute('aria-busy', 'false');
    return;
  }
  fromHash();
  if (!state.selected && rows.length > 0) state.selected = rows[0].slug;
  render();
})();
