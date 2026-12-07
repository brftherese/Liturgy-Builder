import { ORDINARY_TEXTS } from './ordinary-texts.js';

const order = ['Kyrie','Gloria','Credo','Sanctus','Mystery of Faith','Agnus Dei'];
export function ordinaryItems(rubrics, setting='') {
  return order.filter(title => title !== 'Gloria' || rubrics.gloria).filter(title => title !== 'Credo' || rubrics.creed).map(title => {
    const key = ({'Mystery of Faith':'mysteryOfFaith','Agnus Dei':'agnusDei'}[title] || title.toLowerCase());
    const value = ORDINARY_TEXTS[key] || {latin:'',english:''};
    const isMystery = title === 'Mystery of Faith';
    const itemSetting = title === 'Credo' ? 'Credo III' : setting;
    return { id:`ordinary-${key}`, type:'ordinary', title, reference:'Roman Missal', latinText:isMystery ? value.latin : '', text:isMystery ? value.english : '', translationStatus:'reviewed', setting:itemSetting, metadata:{ setting:itemSetting } };
  });
}
export function mergeMassOrder(propers, readings, rubrics, setting) {
  const byTitle = title => propers.find(x => x.title === title);
  const reading = (title, value, citation='') => value?.commentary ? {id:`reading-${title.toLowerCase().replaceAll(' ','-')}`,type:'reading',title,reference:citation,text:value.commentary,latinText:'',translationStatus:'reviewed'} : null;
  const first = reading('First Reading', readings?.firstReading, readings?.firstReading?.citation);
  const second = reading('Second Reading', readings?.secondReading, readings?.secondReading?.citation);
  const gospel = reading('Gospel', readings?.gospel, readings?.gospel?.citation);
  const seasonal = propers.find(x => x.title === 'Tract') || propers.find(x => x.title === 'Alleluia');
  const names = ['Introit','Kyrie',...(rubrics.gloria?['Gloria']:[]),...(first?[first]:[]),...(byTitle('Gradual')?[byTitle('Gradual')]:[]),...(second?[second]:[]),...(seasonal?[seasonal]:[]),...(gospel?[gospel]:[]),...(rubrics.creed?['Credo']:[]),'Offertorio','Sanctus','Mystery of Faith','Agnus Dei','Communio'];
  const ordinary = ordinaryItems(rubrics, setting); return names.map(entry => typeof entry === 'object' ? entry : ordinary.find(x => x.title === entry) || byTitle(entry)).filter(Boolean);
}
