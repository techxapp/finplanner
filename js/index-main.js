(function () {
    'use strict';

    // ── Per-locale slider ranges and defaults ──────────────────────────
    const PROFILES = {
        'en-IN': {
            loan: { min: 500000, max: 5000000, step: 50000, def: 2500000 },
            rate: { def: 8.9, sliderMin: 1, sliderMax: 15, sliderStep: 0.1 },
            tenure: 25
        },
        'en-US': {
            loan: { min: 50000, max: 1000000, step: 10000, def: 350000 },
            rate: { def: 6.75, sliderMin: 2, sliderMax: 12, sliderStep: 0.05 },
            tenure: 30
        }
    };

    // ── State ──────────────────────────────────────────────────────────
    let locale = 'en-IN';
    let mode   = 'sip';
    let amortOpen = false;
    let chartAmort = null;

    // ── DOM helpers ────────────────────────────────────────────────────
    const el  = id => document.getElementById(id);
    const set = (id, v) => { el(id).textContent = v; };

    // ── Number helpers ─────────────────────────────────────────────────
    const parse = s => parseFloat(String(s).replace(/[^0-9.]/g, '')) || 0;
    const fmt   = n => Math.round(n).toLocaleString(locale);
    const fmtR  = n => n.toFixed(2);

    // ── Charts ─────────────────────────────────────────────────────────
    const CHART_BASE = {
        type: 'doughnut',
        options: {
            cutout: '72%',
            animation: { duration: 350 },
            plugins: {
                legend: { display: false },
                tooltip: {
                    callbacks: { label: ctx => '  ' + fmt(ctx.parsed) }
                }
            }
        }
    };

    const chartEmi = new Chart(el('emi_chart'), {
        ...CHART_BASE,
        data: {
            labels: ['Principal', 'Interest'],
            datasets: [{ data: [0, 0], backgroundColor: ['#7c3aed', '#dc2626'], borderWidth: 0, hoverOffset: 6 }]
        }
    });

    const chartSip = new Chart(el('sip_chart'), {
        ...CHART_BASE,
        data: {
            labels: ['Invested', 'Gain'],
            datasets: [{ data: [0, 0], backgroundColor: ['#7c3aed', '#10b981'], borderWidth: 0, hoverOffset: 6 }]
        }
    });

    // ── EMI calculation ────────────────────────────────────────────────
    function calcEmi() {
        const P = parse(el('loan_amt').value);
        const r = parseFloat(el('emi_rate').value) / (12 * 100);
        const n = parseInt(el('tenure').value) * 12;
        if (!P || !r || !n) return { emi: 0, interest: 0, P: 0, n: 0 };
        const emi = P * r * Math.pow(1 + r, n) / (Math.pow(1 + r, n) - 1);
        const interest = emi * n - P;
        return { emi, interest, P, n };
    }

    // ── SIP needed to offset interest ─────────────────────────────────
    function calcSip(interest, emi) {
        const r = parseFloat(el('sip_rate').value) / (12 * 100);
        const n = parseInt(el('sip_tenure').value) * 12;
        if (!r || !n || interest <= 0) return { sip: 0, invested: 0, gain: 0 };
        const coeff = (Math.pow(1 + r, n) - 1) * (1 + r) / r;
        const total = interest / (1 - n / coeff);
        const sip = total / coeff;
        const invested = sip * n;
        const gain = total - invested;
        return { sip, invested, gain, outflow: sip + emi };
    }

    // ── Lumpsum needed to offset interest ─────────────────────────────
    function calcLumpsum(interest) {
        const r = parseFloat(el('sip_rate').value) / 100;
        const n = parseInt(el('sip_tenure').value);
        if (!r || !n || interest <= 0) return { lumpsum: 0, invested: 0, gain: 0 };
        const coeff = Math.pow(1 + r, n);
        const lumpsum = interest / (coeff - 1);
        const gain = lumpsum * (coeff - 1); // = interest
        return { lumpsum, invested: lumpsum, gain };
    }

    // ── Main calculate ─────────────────────────────────────────────────
    function calculate() {
        const { emi, interest, P } = calcEmi();

        // EMI card values
        set('emi_amt', fmt(emi));

        // EMI bar + bracket labels
        const pPct = (P + interest) > 0 ? P / (P + interest) * 100 : 50;
        el('emi_bar_p').style.width = pPct + '%';
        el('emi_bar_i').style.width = (100 - pPct) + '%';
        set('lbl_principal', '(' + fmt(P) + ')');
        set('lbl_interest',  '(' + fmt(interest) + ')');

        // EMI chart
        chartEmi.data.datasets[0].data = [P, interest];
        chartEmi.update('none');

        // Summary loan + interest
        set('sum_loan', fmt(P));
        set('sum_interest', fmt(interest));

        // Investment card
        let invested = 0, gain = 0;
        if (mode === 'sip') {
            const res = calcSip(interest, emi);
            set('sip_amt', fmt(res.sip));
            set('outflow_amt', fmt(res.outflow));
            el('row_outflow').style.display = 'flex';
            invested = res.invested; gain = res.gain;
        } else {
            const res = calcLumpsum(interest);
            set('sip_amt', fmt(res.lumpsum));
            el('row_outflow').style.display = 'none';
            invested = res.invested; gain = res.gain;
        }

        // SIP bar + bracket labels
        const iPct = (invested + gain) > 0 ? invested / (invested + gain) * 100 : 50;
        el('sip_bar_p').style.width = iPct + '%';
        el('sip_bar_g').style.width = (100 - iPct) + '%';
        set('lbl_invested', '(' + fmt(invested) + ')');
        set('lbl_gain',     '(' + fmt(gain) + ')');

        // SIP chart
        chartSip.data.datasets[0].data = [invested, gain];
        chartSip.update('none');

        // Summary gain + net
        set('sum_gain', fmt(gain));
        const net = interest - gain;
        if (Math.abs(net) < 10) {
            set('sum_net', '₹0 ✓');
            el('sum_net').style.color = '#6ee7b7';
            el('sum_net_card').className = 'sc sc-g';
        } else if (net > 0) {
            set('sum_net', fmt(net));
            el('sum_net').style.color = '#fca5a5';
            el('sum_net_card').className = 'sc sc-r';
        } else {
            set('sum_net', '₹0 ✓');
            el('sum_net').style.color = '#6ee7b7';
            el('sum_net_card').className = 'sc sc-g';
        }

        // Rebuild amort if open
        if (amortOpen) buildAmortTable();
    }

    // ── Amortisation table ─────────────────────────────────────────────
    function toggleAmort() {
        amortOpen = !amortOpen;
        el('amort-wrapper').style.display = amortOpen ? 'block' : 'none';
        el('amort-icon').style.transform = amortOpen ? 'rotate(180deg)' : '';
        if (amortOpen) buildAmortTable();
    }

    function buildAmortTable() {
        let bal = parse(el('loan_amt').value);
        const annRate = parseFloat(el('emi_rate').value) / 100;
        const terms = parseInt(el('tenure').value) * 12;
        if (!bal || !annRate || !terms) { el('div_amortisation').innerHTML = '<p style="padding:20px;color:var(--muted)">Enter valid loan details above.</p>'; return; }
        const mr = annRate / 12;
        const payment = bal * mr / (1 - Math.pow(1 + mr, -terms));

        let html = '<table class="at"><thead><tr><th>Year</th><th>Balance</th><th>Interest</th><th>Principal</th></tr></thead><tbody>';
        let annI = 0, annP = 0;
        const chartLabels = [], chartBal = [], chartInt = [], chartPrin = [];

        for (let i = 1; i <= terms; i++) {
            const interest = bal * mr;
            const principal = payment - interest;
            annI += interest; annP += principal; bal -= principal;
            if (i % 12 === 0) {
                const safeBal = Math.max(0, bal);
                html += `<tr><td>${i / 12}</td><td>${fmt(safeBal)}</td><td>${fmt(annI)}</td><td>${fmt(annP)}</td></tr>`;
                chartLabels.push('Yr ' + (i / 12));
                chartBal.push(Math.round(safeBal));
                chartInt.push(Math.round(annI));
                chartPrin.push(Math.round(annP));
                annI = annP = 0;
            }
        }
        html += '</tbody></table>';
        el('div_amortisation').innerHTML = html;

        const cur = locale === 'en-IN' ? '₹' : '$';
        const fmtShort = v => {
            if (v >= 1e7) return cur + (v / 1e7).toFixed(1) + 'Cr';
            if (v >= 1e5) return cur + (v / 1e5).toFixed(1) + 'L';
            if (v >= 1e3) return cur + (v / 1e3).toFixed(0) + 'K';
            return cur + v;
        };
        const isDark = document.documentElement.getAttribute('data-theme') !== 'light';
        const textClr  = isDark ? '#f1f5f9' : '#17132e';
        const mutedClr = isDark ? '#94a3b8' : '#5f5b78';
        const gridClr  = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(30,27,75,0.06)';

        if (chartAmort) { chartAmort.destroy(); chartAmort = null; }
        chartAmort = new Chart(el('amort_chart'), {
            type: 'line',
            data: {
                labels: chartLabels,
                datasets: [
                    {
                        label: 'Balance',
                        data: chartBal,
                        borderColor: '#7c3aed',
                        backgroundColor: 'rgba(124,58,237,0.08)',
                        fill: true, tension: 0.4, pointRadius: 3, borderWidth: 2
                    },
                    {
                        label: 'Annual Interest',
                        data: chartInt,
                        borderColor: '#dc2626',
                        backgroundColor: 'transparent',
                        fill: false, tension: 0.4, pointRadius: 3, borderWidth: 2
                    },
                    {
                        label: 'Annual Principal',
                        data: chartPrin,
                        borderColor: '#10b981',
                        backgroundColor: 'transparent',
                        fill: false, tension: 0.4, pointRadius: 3, borderWidth: 2
                    }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                interaction: { mode: 'index', intersect: false },
                animation: { duration: 400 },
                plugins: {
                    legend: {
                        labels: { color: textClr, font: { size: 11, weight: '600' }, boxWidth: 12, padding: 12 }
                    },
                    tooltip: {
                        callbacks: {
                            label: ctx => '  ' + ctx.dataset.label + ': ' + fmt(ctx.parsed.y)
                        }
                    }
                },
                scales: {
                    x: {
                        ticks: { color: mutedClr, font: { size: 11 } },
                        grid: { color: gridClr }
                    },
                    y: {
                        ticks: { color: mutedClr, font: { size: 11 }, callback: fmtShort },
                        grid: { color: gridClr }
                    }
                }
            }
        });
    }

    // ── Slider ↔ input sync ────────────────────────────────────────────
    function linkSlider(inputId, sliderId) {
        el(inputId).addEventListener('input', () => { el(sliderId).value = el(inputId).value; calculate(); });
        el(sliderId).addEventListener('input', () => { el(inputId).value = el(sliderId).value; calculate(); });
    }
    linkSlider('tenure',     'slider_tenure');
    linkSlider('emi_rate',   'slider_emi_rate');
    linkSlider('sip_rate',   'slider_sip_rate');
    linkSlider('sip_tenure', 'slider_sip_tenure');

    // Loan amount (text with formatting)
    el('loan_amt').addEventListener('input', () => {
        el('slider_loan_amt').value = parse(el('loan_amt').value);
        calculate();
    });
    el('loan_amt').addEventListener('blur', () => {
        el('loan_amt').value = fmt(parse(el('loan_amt').value));
    });
    el('slider_loan_amt').addEventListener('input', () => {
        el('loan_amt').value = fmt(parse(el('slider_loan_amt').value));
        calculate();
    });
    // Dynamic range expansion for loan slider
    el('slider_loan_amt').addEventListener('change', () => {
        const s = el('slider_loan_amt');
        const base = PROFILES[locale].loan;
        const max = +s.getAttribute('max');
        const min = +s.getAttribute('min');
        const step = +s.getAttribute('step');
        if (+s.value >= max) {
            s.setAttribute('max', max * 2);
            s.setAttribute('min', max);
            s.setAttribute('step', step * 2);
        } else if (+s.value <= min && min > base.min) {
            if (min <= base.max) {
                // back to the base range
                s.setAttribute('max', base.max);
                s.setAttribute('min', base.min);
                s.setAttribute('step', base.step);
            } else {
                s.setAttribute('max', min);
                s.setAttribute('min', Math.floor(min / 2));
                s.setAttribute('step', Math.max(base.step, Math.floor(step / 2)));
            }
        }
    });

    // EMI tenure also syncs SIP tenure
    el('slider_tenure').addEventListener('input', () => {
        el('sip_tenure').value = el('tenure').value;
        el('slider_sip_tenure').value = el('tenure').value;
    });
    el('tenure').addEventListener('input', () => {
        el('sip_tenure').value = el('tenure').value;
        el('slider_sip_tenure').value = el('tenure').value;
    });

    // ── Mode toggle ────────────────────────────────────────────────────
    function setMode(m) {
        mode = m;
        el('btn_sip').classList.toggle('on', m === 'sip');
        el('btn_lumpsum').classList.toggle('on', m === 'lumpsum');
        el('lbl_inv_type').textContent = m === 'sip' ? 'Monthly SIP' : 'Lumpsum Amount';
        calculate();
    }
    window.setMode = setMode;

    // ── Locale toggle ──────────────────────────────────────────────────
    function applyProfile(l) {
        const p = PROFILES[l];
        const s = el('slider_loan_amt');
        s.setAttribute('min', p.loan.min);
        s.setAttribute('max', p.loan.max);
        s.setAttribute('step', p.loan.step);
        s.value = p.loan.def;
        el('loan_amt').value = fmt(p.loan.def);

        const rs = el('slider_emi_rate');
        rs.setAttribute('min', p.rate.sliderMin);
        rs.setAttribute('max', p.rate.sliderMax);
        rs.setAttribute('step', p.rate.sliderStep);
        rs.value = p.rate.def;
        el('emi_rate').value = p.rate.def;

        ['tenure', 'slider_tenure', 'sip_tenure', 'slider_sip_tenure'].forEach(id => { el(id).value = p.tenure; });
    }

    function setLocale(l) {
        if (!PROFILES[l]) l = 'en-IN';
        const changed = l !== locale;
        locale = l;
        if (changed) applyProfile(l);
        const btn = el('locale-toggle');
        if (btn) btn.textContent = l === 'en-IN' ? '₹' : '$';
        setCookie('fp_locale', l, 365);
        calculate();
        el('loan_amt').value = fmt(parse(el('loan_amt').value));
    }
    window.setLocale   = setLocale;
    window.toggleLocale = () => setLocale(locale === 'en-IN' ? 'en-US' : 'en-IN');

    // ── Amort toggle ───────────────────────────────────────────────────
    window.toggleAmort = toggleAmort;
    toggleAmort();

    // ── Theme ──────────────────────────────────────────────────────────
    function getCookie(n) { const m = document.cookie.match('(?:^|; )' + n + '=([^;]*)'); return m ? decodeURIComponent(m[1]) : null; }
    function setCookie(n, v, d) { document.cookie = n + '=' + encodeURIComponent(v) + '; expires=' + new Date(Date.now() + d * 864e5).toUTCString() + '; path=/'; }
    function applyTheme(t) {
        document.documentElement.setAttribute('data-theme', t);
        const icon = el('theme-toggle').querySelector('i');
        if (icon) icon.className = t === 'light' ? 'fa-solid fa-moon' : 'fa-solid fa-sun';
    }
    el('theme-toggle').addEventListener('click', () => {
        const cur = document.documentElement.getAttribute('data-theme') || 'dark';
        const next = cur === 'dark' ? 'light' : 'dark';
        applyTheme(next);
        setCookie('fp_theme', next, 365);
    });

    // ── Init ───────────────────────────────────────────────────────────
    applyTheme(getCookie('fp_theme') || 'dark');
    const savedLocale = getCookie('fp_locale');
    if (savedLocale) setLocale(savedLocale);
    calculate();

})();
