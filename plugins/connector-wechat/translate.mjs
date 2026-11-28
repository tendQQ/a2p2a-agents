import {language,interpolate} from '../../src/i18n.mjs';
import copy from './copy.mjs';

export function t(key,vars){
 return interpolate(copy[language]?.[key]??copy.en[key]??key,vars);
}
