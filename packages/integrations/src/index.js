// Gori's built-in integrations, in the order the dashboard and the tool listings show them. Each follows core's integration
// contract (docs/development.md, "Adding an integration"); pass the list to createHandler as `integrations`.
import kakaoSearch from './kakao_search/index.js';
import dart from './dart/index.js';
import datagokr from './datagokr/index.js';
import nts from './nts/index.js';
import krx from './krx/index.js';
import law from './law/index.js';
import ecos from './ecos/index.js';
import kis from './kis/index.js';
import gmail from './gmail/index.js';
import youtube from './youtube/index.js';
import googleCalendar from './google_calendar/index.js';
import googleDrive from './google_drive/index.js';
import instagram from './instagram/index.js';
import kakao from './kakao/index.js';
import naver from './naver/index.js';
import naverworks from './naverworks/index.js';
import cafe24 from './cafe24/index.js';
import solapi from './solapi/index.js';
import popbill from './popbill/index.js';
import deliveryTracker from './delivery_tracker/index.js';
import hwp from './hwp/index.js';

const all = [
  kakaoSearch,
  dart,
  datagokr,
  nts,
  krx,
  law,
  ecos,
  kis,
  gmail,
  youtube,
  googleCalendar,
  googleDrive,
  instagram,
  kakao,
  naver,
  naverworks,
  cafe24,
  solapi,
  popbill,
  deliveryTracker,
  hwp,
];
// Core's BUILT_IN mark (catalog.js): lets these declare internal features such as triggers.
for (const integration of all) integration[Symbol.for('gori.built_in')] = true;

export {
  kakaoSearch,
  dart,
  datagokr,
  nts,
  krx,
  law,
  ecos,
  kis,
  gmail,
  youtube,
  googleCalendar,
  googleDrive,
  instagram,
  kakao,
  naver,
  naverworks,
  cafe24,
  solapi,
  popbill,
  deliveryTracker,
  hwp,
};
export default all;
