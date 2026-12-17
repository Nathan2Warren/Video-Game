import { readDistrictIndex, type MiamiTableFile, type ViewIndex } from '@game/shared/miami-tables';
import { browserInflate } from './miami-tables';

export type { ViewIndex };
export const viewIndex = (file: MiamiTableFile): Promise<ViewIndex> => readDistrictIndex(file, browserInflate);
