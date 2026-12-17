import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../assets/js/main.js', import.meta.url), 'utf8');

function harness({ search="?utm_campaign=incoming_direct_campaign&yclid=test-click-id", referrer="", campaigns={}, storage = new Map(), blocked = false, eligibility = false, calculator = false, queued = false, pathname = '/lp/rabota-kurerom/' } = {}) {
  const events = new Map();
  const calls = [];
  const scripts = [];
  const node = (extra = {}) => ({ hidden: true, addEventListener(name, fn) { this[name] = fn; }, ...extra });
  const check = node({ open: false });
  const result = node({ textContent: '' });
  const register = node(), explore = node();
  const form = node({ elements: { readiness:{value:'week'}, age: { value: 'adult' }, transport: { value: 'walking' }, city: { value: 'private city value' } }, querySelector: s => s.includes("next-register") ? register : s.includes("next-explore") ? explore : result });
  const outputs = Object.fromEntries(['hours', 'days', 'result', 'net'].map(key => [key, node({ textContent: '' })]));
  const calc = node({
    checkValidity:()=>true, elements: { rate:{value:'380'}, hours: {value:'5'}, days: {value:'5'}, expenses: {value:'3000'}, tax: {value:'4'} },
    querySelector(selector) {
      if (selector.includes(':checked')) return {value:'380'};
      if (selector.includes('"hours"')) return outputs.hours;
      if (selector.includes('"days"')) return outputs.days;
      return selector.includes('-net') ? outputs.net : outputs.result;
    }
  });
  const nodes = {
    '[data-eligibility-check]': eligibility ? check : null,
    '[data-eligibility-form]': eligibility ? form : null,
    '[data-eligibility-form] [name="transport"]': eligibility ? form.elements.transport : null,
    '[data-income-calculator]': calculator ? calc : null,
  };
  const ctas = [{href:'default'}, {href:'default'}];
  const document = {referrer, querySelectorAll: () => ctas,
    body: {dataset: {partnerCampaigns:JSON.stringify(campaigns), metrikaId:'109618174', registrationClickGoal:'registration_cta_click', landingVariant:'test-v1'}},
    querySelector: selector => nodes[selector] || null,
    createElement: () => ({}),
    head: {append: tag => scripts.push(tag)},
    addEventListener: (name, fn) => events.set(name, fn)
  };
  const window = queued ? {} : { ym: (...args) => calls.push(args) };
  const sessionStorage = {
    getItem(key) { if (blocked) throw Error('blocked'); return storage.get(key) ?? null; },
    setItem(key, value) { if (blocked) throw Error('blocked'); storage.set(key, value); },
    removeItem(key) { if (blocked) throw Error('blocked'); storage.delete(key); }
  };
  vm.runInNewContext(source, {URLSearchParams, document, window, sessionStorage, location: {origin:'https://kurergo.ru', pathname, search}, Intl, Date});
  const click = (placement = 'hero') => {
    const link = {href:'https://example.invalid/selfreg/?user_invite_code=fixture-agent&utm_campaign=direct_avto_kurergo',dataset:{cta:placement},hasAttribute: name => name === 'data-registration-cta'};
    const event = {target:{closest:()=>link},defaultPrevented:false,preventDefault(){this.defaultPrevented=true;}};
    events.get('click')(event);
    return {link,event};
  };
  const goals = name => calls.filter(args => args[1] === 'reachGoal' && args[2] === name);
  return {ctas, register, explore, calls, scripts, click, goals, storage, form, check, result, calc, outputs, window};
}

test('analytics starts immediately without a stored decision or user action', () => {
  const h = harness();
  assert.equal(h.scripts.length, 1);
  assert.match(h.scripts[0].src, /metrika\/tag\.js\?id=109618174$/);
  assert.equal(h.scripts[0].async, true);
  const init = h.calls.find(args => args[1] === 'init');
  assert.equal(init[2].webvisor, false);
  h.click();
  assert.equal(h.goals('registration_cta_click').length, 1);
});

test('legacy stored decisions do not prevent automatic analytics', () => {
  for (const value of ['declined', 'accepted']) {
    const h = harness({storage:new Map([['kg:analytics', value]])});
    assert.equal(h.scripts.length, 1);
    h.click();
    assert.equal(h.goals('registration_click_unique').length, 1);
  }
});

test('early clicks queue safely while the analytics library is loading or blocked', () => {
  const h = harness({queued:true});
  h.click(); h.click();
  const queued = h.window.ym.a.map(args => Array.from(args));
  assert.equal(queued.filter(args => args[1] === 'init').length, 1);
  assert.equal(queued.filter(args => args[2] === 'registration_cta_click').length, 2);
  assert.equal(queued.filter(args => args[2] === 'registration_click_unique').length, 1);
});

test('every click is measured, unique conversion occurs once across pages in the same tab', () => {
  const h = harness();
  h.click(); h.click();
  assert.equal(h.goals('registration_cta_click').length, 2);
  assert.equal(h.goals('registration_click_unique').length, 1);
  assert.equal(h.scripts.length, 1);
  const nextPage = harness({storage:h.storage});
  nextPage.click();
  assert.equal(nextPage.goals('registration_cta_click').length, 1);
  assert.equal(nextPage.goals('registration_click_unique').length, 0);
});

test('blocked storage does not break registration or in-page deduplication', () => {
  const h = harness({blocked:true});
  h.click(); h.click();
  assert.equal(h.goals('registration_cta_click').length, 2);
  assert.equal(h.goals('registration_click_unique').length, 1);
});

test('unknown city and every age/transport combination require official verification', () => {
  const h = harness({eligibility:true});
  for (const age of ['under18', 'adult']) {
    for (const transport of ['walking', 'bike', 'car']) {
      h.form.elements.age.value = age;
      h.form.elements.transport.value = transport;
      h.form.submit({preventDefault(){}});
      assert.equal(h.result.hidden, false);
      assert.match(h.result.textContent, /нет подтверждённых актуальных данных/);
      assert.match(h.result.textContent, /официальной анкете/);
    }
  }
  assert.equal(h.goals('eligibility_check_completed').length, 6);
  assert.ok(!JSON.stringify(h.calls).includes('private city value'));
  assert.ok(!JSON.stringify([...h.storage]).includes('private city value'));
});

test('calculator subtracts user-entered expenses and tax, and supports a negative balance', () => {
  const h = harness({calculator:true});
  const numeric = text => Number(text.replace(/\s/g, ''));
  assert.equal(numeric(h.outputs.result.textContent), 41800);
  assert.equal(numeric(h.outputs.net.textContent), 37128);
  h.calc.elements.expenses.value = '50000';
  h.calc.input();
  assert.equal(numeric(h.outputs.net.textContent), -9872);
});


test('auto experiment emits one legacy goal per placement and never blocks or rewrites the direct link', () => {
  const h = harness({pathname:'/avto-direct/'});
  const placements = ['header','hero','calculator','requirements','final','sticky','footer'];
  for (const placement of placements) {
    const {link,event} = h.click(placement);
    assert.equal(event.defaultPrevented, false);
    assert.match(link.href, /utm_campaign=direct_avto_kurergo$/);
  }
  const clicks = h.goals('registration_cta_click');
  assert.equal(clicks.length, placements.length);
  assert.deepEqual(clicks.map(args => args[3].placement), placements);
  assert.ok(clicks.every(args => args[0] === 109618174));
  assert.ok(clicks.every(args => args[3].landing_url === 'https://kurergo.ru/avto-direct/'));
});

test('visitors researching conditions see information instead of a second form link', () => {
  const h = harness({eligibility:true});
  h.form.elements.readiness.value='explore';
  h.form.submit({preventDefault(){}});
  assert.equal(h.register.hidden,true);
  assert.equal(h.explore.hidden,false);
  h.form.input();
  assert.equal(h.result.hidden,true);
  h.form.elements.readiness.value='today';
  h.form.submit({preventDefault(){}});
  assert.equal(h.explore.hidden,true);
  assert.equal(h.register.hidden,false);
  assert.equal(h.goals('registration_cta_click').length,0);
});

test('no hourly rate means no projected pay', () => {
  const h=harness({calculator:true});
  h.calc.elements.rate.value='';
  h.calc.input();
  assert.equal(h.outputs.result.textContent,'—');
  assert.equal(h.outputs.net.textContent,'—');
});

test('approved landing groups keep their official links across internal pages only', () => {
  const campaigns=JSON.parse(readFileSync(new URL('../data/partner_campaigns.json',import.meta.url),'utf8'));
  assert.equal(new Set(Object.values(campaigns).map(c=>c.group)).size,5);
  for(const [key, campaign] of Object.entries(campaigns)) {
    const url=new URL(campaign.url);
    assert.equal(url.origin,'https://reg.eda.yandex.ru');
    assert.equal(url.searchParams.get('utm_campaign'),key);
    for(const search of ['?utm_content=123_'+campaign.group+'_mobile&yclid=private','?kg_group='+campaign.group]) {
      const h=harness({campaigns,search});
      assert.ok(h.ctas.every(link=>link.href===campaign.url));
      assert.equal(h.storage.get('kg:campaign'),key);
      const next=harness({campaigns,search:'',referrer:'https://kurergo.ru/',storage:h.storage});
      assert.equal(next.ctas[0].href,campaign.url);
      const other=harness({campaigns,search:'?kg_group=unknown',storage:h.storage});
      assert.equal(other.ctas[0].href,'default');
    }
  }
});
