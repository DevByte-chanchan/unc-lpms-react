import { fetchJson } from '../../../shared/api.js';
import { DEFAULT_FORM_INFO, mergeFormInfo } from './formInfo.js';

let cached = null;

export const fetchFormInfo = async () => {
  if (cached) return cached;
  try {
    const res = await fetchJson('/api/form-settings');
    const list = Array.isArray(res) ? res : (res?.settings || []);
    const tosSetting = list.find((s) => s.form_key === 'tos');
    if (tosSetting) {
      cached = mergeFormInfo({
        tos: {
          docControlNo: tosSetting.doc_control_no,
          revisionNo: tosSetting.revision_no,
          effectivity: tosSetting.effectivity,
        },
      });
      return cached;
    }
    return DEFAULT_FORM_INFO;
  } catch {
    return DEFAULT_FORM_INFO;
  }
};
