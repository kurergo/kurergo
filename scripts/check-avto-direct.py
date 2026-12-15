"""Validate the isolated auto-courier experiment after a Hugo build.

Usage: python3 scripts/check-avto-direct.py BUILD_DIR [CAMPAIGN_DATA_JSON]
The second argument permits explicitly synthetic fixture data for local tests.
"""
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlsplit, parse_qs
import json
import sys
import tomllib

root = Path(sys.argv[1])
data_file = Path(sys.argv[2]) if len(sys.argv) > 2 else Path('data/partner_campaigns.json')
expected = json.loads(data_file.read_text())['direct_avto_kurergo']['url']
assert expected, 'A full, verified partner URL is required'
config = tomllib.loads(Path('hugo.toml').read_text())['params']

class Page(HTMLParser):
    def __init__(self, text):
        super().__init__()
        self.links = []
        self.robots = ''
        self.body = {}
        self.scripts = []
        self.feed(text)

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == 'a': self.links.append(attrs)
        if tag == 'body': self.body = attrs
        if tag == 'meta' and attrs.get('name') == 'robots': self.robots = attrs['content']
        if tag == 'script' and attrs.get('src'): self.scripts.append(attrs['src'])

text = (root / 'avto-direct/index.html').read_text()
page = Page(text)
buttons = [a for a in page.links if 'data-registration-cta' in a]
assert {'header', 'hero', 'calculator', 'requirements', 'final', 'sticky', 'footer'} <= {a['data-cta'] for a in buttons}
for a in buttons:
    assert a['href'] == expected, (a.get('data-cta'), a['href'])
    url = urlsplit(a['href'])
    query = parse_qs(url.query, keep_blank_values=True)
    assert url.scheme == 'https'
    assert len(query.get('user_invite_code', [])) == 1 and query['user_invite_code'][0]
    assert query.get('utm_campaign') == ['direct_avto_kurergo']
    assert 'direct_avto_eda' not in a['href']
    assert not a['href'].startswith('/go/')
assert 'noindex' in page.robots
assert page.body['data-metrika-id'] == '109618174'
assert page.body['data-registration-click-goal'] == 'registration_cta_click'
assert 'Доставка еды на личном автомобиле' in text
assert 'Перейти к анкете Яндекс Еды' in text
assert 'Анкета откроется на сайте Яндекс Еды' in text
# Shared editorial content must stay present instead of drifting into a separate copy.
normal = Page((root / 'rabota_na_avto.html').read_text())
for phrase in ['Работа на авто: что проверить до регистрации', 'Требования выбранного направления', 'Подробная методика стоимости пробега']:
    assert phrase in text, phrase
for path in root.rglob('*.html'):
    if path == root / 'avto-direct/index.html': continue
    other = Page(path.read_text())
    for a in other.links:
        assert urlsplit(a.get('href', '')).path != '/avto-direct/', f'Experiment leaked into navigation: {path}'
        if 'data-registration-cta' in a:
            assert a['href'] == config['referral_url'], (path, a['href'])
assert all(a['href'] == config['referral_url'] for a in normal.links if 'data-registration-cta' in a)
for path in root.rglob('*.xml'):
    assert 'https://kurergo.ru/avto-direct/' not in path.read_text(), f'Experiment leaked into XML: {path}'
print(f'OK: {len(buttons)} direct native registration links; unique partner campaign and agent code; noindex; hidden from navigation, RSS and sitemap; existing registration routes unchanged.')
