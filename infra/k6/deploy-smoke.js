// Light traffic to run while a deploy happens: any 5xx fails the run (RNF-11). Not a load test.
//   k6 run -e BASE_URL=https://... infra/k6/deploy-smoke.js
/* global __ENV */
import http from 'k6/http';
import { check } from 'k6';
import { Counter } from 'k6/metrics';

const serverErrors = new Counter('server_errors');

export const options = {
  scenarios: {
    // 2 requests a second to each route stays under the rate limit of one address.
    steady: { executor: 'constant-arrival-rate', rate: 2, timeUnit: '1s', duration: __ENV.DURATION || '5m', preAllocatedVUs: 5 },
  },
  thresholds: { server_errors: ['count==0'], http_req_failed: ['rate==0'] },
};

export default function () {
  serverErrors.add(0);
  for (const path of ['/health', '/ready']) {
    const response = http.get(`${__ENV.BASE_URL}${path}`);
    if (response.status === 0 || response.status >= 500) {
      serverErrors.add(1);
    }
    check(response, { 'answers 200': (r) => r.status === 200 });
  }
}
