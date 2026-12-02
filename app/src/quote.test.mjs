import { parseRequest, quoteTotals } from './quote.js';
const P = [['logo','Logo Design Package',8000],['brand_identity','Brand Identity Package',20000],['tagline','Tagline Design',2000],['brand_name','Brand Name Selection',5000],['brochure','Brochure Design (per page)',1000],['label_main','Label Main',3000],['label_variant','Label Variant',1500],['packaging_main','Pack Main',4000],['packaging_variant','Pack Variant',2000],['tshirt','T-Shirt',2000],['business_card','Business Card',1800]].map(([key,name,price])=>({key,name,detail:'',price}));
let bad = 0;
const T = (txt, want, extra) => {
  const r = parseRequest(txt, P), got = r.items.map(i => `${i.key}x${i.qty}@${i.rate}`).join(' ');
  const ok = got === want && (!extra || extra(r));
  if (!ok) { bad++; console.log('FAIL:', txt, '\n   got ', got, '| disc', r.discount, r.discountPct, '\n   want', want); } else console.log('ok  :', txt);
};
T('logo', 'logox1@8000');
T('Logo design and brand name selection', 'logox1@8000 brand_namex1@5000');
T('logo + tagline + business card', 'logox1@8000 taglinex1@2000 business_cardx1@1800');
T('3 labels and 2 variants', 'label_mainx3@3000 label_variantx2@1500');
T('label design main 1 and 4 variants', 'label_mainx1@3000 label_variantx4@1500');
T('packaging 2 designs, 5 variants', 'packaging_mainx2@4000 packaging_variantx5@2000');
T('brochure 8 pages', 'brochurex8@1000');
T('10 page brochure', 'brochurex10@1000');
T('brand identity package', 'brand_identityx1@20000');
T('logo for 6000 and brand name selection for 3000', 'logox1@6000 brand_namex1@3000');
T('logo, brand name, 10% discount', 'logox1@8000 brand_namex1@5000', r => r.discountPct === 10);
T('logo and tagline discount 500', 'logox1@8000 taglinex1@2000', r => r.discount === 500);
T('two tshirt designs', 'tshirtx2@2000');
T('Abhishek real estate 9176966666 logo and brand name', 'logox1@8000 brand_namex1@5000', r => r.phone === '9176966666');
T('logo\nbrand name selection\n3 labels', 'logox1@8000 brand_namex1@5000 label_mainx3@3000');
T('visiting card x 2', 'business_cardx2@1800');
T('Logo ₹6,000 and brand name ₹3,000', 'logox1@6000 brand_namex1@3000');
const q = quoteTotals([{ qty: 2, rate: 3000 }, { qty: 1, rate: 1500 }], 500); if (q.sub !== 7500 || q.total !== 7000) { bad++; console.log('FAIL totals', q); }
console.log(bad ? bad + ' FAILED' : 'all parser tests passed'); process.exit(bad ? 1 : 0);
