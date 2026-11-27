from pathlib import Path
import unittest
from xml.etree import ElementTree as ET


class HomepageTests(unittest.TestCase):
    def setUp(self):
        self.root = Path(__file__).resolve().parent
        html = (self.root / 'index.html').read_text(encoding='utf-8')
        self.body = ET.fromstring(html[html.index('<body'):html.index('</html>')])

    def test_navigation(self):
        ids = [element.get('id') for element in self.body.iter()]
        for link in self.body.iter('a'):
            self.assertEqual(ids.count(link.attrib['href'].removeprefix('#')), 1)
        self.assertEqual(self.body.find(".//a[@class='button']").get('href'), '#products')

    def test_catalog(self):
        expected = {'coast': [('潮汐', '¥128'), ('月湾', '¥128')],
                    'hills': [('叠岭', '¥158'), ('雾山', '¥158')]}
        links = self.body.findall(".//nav[@aria-label='版画分类']/a")
        self.assertCountEqual([a.attrib['href'][1:] for a in links], expected.keys())
        for group, products in expected.items():
            section = self.body.find(f".//h3[@id='{group}']/..")
            actual = [(card.findtext('h4').split(' · ')[0], card.findtext('p'))
                      for card in section.iter('article')]
            self.assertEqual(actual, products)

    def test_images(self):
        images = list(self.body.iter('img'))
        self.assertEqual(len(images), 5)
        for image in images:
            art = ET.parse(self.root / image.attrib['src']).getroot()
            title = art.findtext('{http://www.w3.org/2000/svg}title')
            self.assertIn(title, image.attrib['alt'])
            self.assertEqual(art.attrib['viewBox'], '0 0 400 520')
        for card in self.body.iter('article'):
            name = card.findtext('h4').split(' · ')[0]
            self.assertIn(name, card.find('.//img').attrib['alt'])
