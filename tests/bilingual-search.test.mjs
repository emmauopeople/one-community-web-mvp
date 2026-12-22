import test from 'node:test';
import assert from 'node:assert/strict';
import {discoveryQuery} from '../services/skill-visibility/src/services/discoveryQuery.js';
test('French and English service words expand to the same parameterized search terms',()=>{
 for(const [en,fr]of [['plumber','plombier'],['carpenter','menuisier'],['mechanic','mécanicien'],['tailor','couturière'],['cleaning','nettoyage']]){
  const a=discoveryQuery({q:en}),b=discoveryQuery({q:fr});assert.equal(a.sql,b.sql);assert.deepEqual(a.params,b.params);
 }
});

test('provider links keep the exact provider scope when searching or paging',()=>{
 const search=discoveryQuery({provider_id:'42',q:'plumber',page:'2'});
 assert.match(search.sql,/s\.provider_id=\$1/);
 assert.match(search.sql,/s\.status='active'/);
 assert.match(search.sql,/u\.gps_consent_withdrawn_at IS NULL/);
 assert.equal(search.params[0],42);
 assert.equal(search.params.at(-1),12);
 for(const id of ['2.5','1e3','0',['42','43']])
  assert.throws(()=>discoveryQuery({provider_id:id}),/Invalid provider id/);
});
