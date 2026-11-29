import {language,interpolate} from 'a2p2a-agents/host';
import copy from './copy.mjs';

export function t(key,vars){
 return interpolate(copy[language()]?.[key]??copy.en[key]??key,vars);
}
