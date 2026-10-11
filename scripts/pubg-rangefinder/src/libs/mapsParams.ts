import erangelMapPic from '@/assets/img/maps/Erangel_Main_High_Res.webp';
import miramarMapPic from '@/assets/img/maps/Miramar_Main_High_Res.webp';
import taegoMapPic from '@/assets/img/maps/Taego_Main_High_Res.webp';
import sanhokMapPic from '@/assets/img/maps/Sanhok_Main_High_Res.webp';
import vikendiMapPic from '@/assets/img/maps/Vikendi_Main_High_Res.webp';
import destonMapPic from '@/assets/img/maps/Deston_Main_High_Res.webp';
import rondoMapPic from '@/assets/img/maps/Rondo_Main_High_Res.webp';

import erangelThumb from '@/assets/img/maps/thumbs/Erangel.webp';
import miramarThumb from '@/assets/img/maps/thumbs/Miramar.webp';
import taegoThumb from '@/assets/img/maps/thumbs/Taego.webp';
import sanhokThumb from '@/assets/img/maps/thumbs/Sanhok.webp';
import vikendiThumb from '@/assets/img/maps/thumbs/Vikendi.webp';
import destonThumb from '@/assets/img/maps/thumbs/Deston.webp';
import rondoThumb from '@/assets/img/maps/thumbs/Rondo.webp';

import { svgGrid } from './mapGrids';

export type mapNamesUnion
    = 'erangel'
    | 'miramar'
    | 'taego'
    | 'sanhok'
    | 'vikendi'
    | 'deston'
    | 'rondo';

// Route keys stay English forever: they own URLs, state and store comparisons.
export const mapList : Array<mapNamesUnion> = [
    'erangel',
    'miramar',
    'taego',
    'sanhok',
    'vikendi',
    'deston',
    'rondo',
];

// Presentation only. Never used for routing, lookups or persistence.
export const mapDisplayNames: {[key in mapNamesUnion]: string} = {
    erangel: '艾伦格',
    miramar: '米拉玛',
    taego: '泰戈',
    sanhok: '萨诺',
    vikendi: '维寒迪',
    deston: '帝斯顿',
    rondo: '荣都',
};

export const mapEnglishNames: {[key in mapNamesUnion]: string} = {
    erangel: 'ERANGEL',
    miramar: 'MIRAMAR',
    taego: 'TAEGO',
    sanhok: 'SANHOK',
    vikendi: 'VIKENDI',
    deston: 'DESTON',
    rondo: 'RONDO',
};

export interface MapMenuItem {
    key: mapNamesUnion;
    displayName: string;
    englishName: string;
}

// Single source of truth for every navigation surface (header, home cards).
export const getMapMenu = (): Array<MapMenuItem> => mapList.map((key) => ({
    key,
    displayName: mapDisplayNames[key],
    englishName: mapEnglishNames[key],
}));

export type mapSizes = '4x4' | '8x8';

interface MapsParam {
    mapName: string;
    displayName: string;
    size: mapSizes;
    layout: string;
    thumbnail: string;
    grid: string;
    defaultZoom: number;
}

type MapsParamsMap = {
    [key in mapNamesUnion]: MapsParam;
}

const zoomMap: {[key in mapSizes]: number} = {
    "4x4" : 0.4,
    "8x8" : 0.3,
}

const mapsParams: MapsParamsMap = {
    erangel: {
        mapName: 'Erangel',
        displayName: mapDisplayNames.erangel,
        size: "8x8",
        layout: erangelMapPic,
        thumbnail: erangelThumb,
        grid: svgGrid["8x8"],
        defaultZoom: zoomMap["8x8"],
    },
    miramar: {
        mapName: 'Miramar',
        displayName: mapDisplayNames.miramar,
        size: "8x8",
        layout: miramarMapPic,
        thumbnail: miramarThumb,
        grid: svgGrid["8x8"],
        defaultZoom: zoomMap["8x8"],
    },
    taego: {
        mapName: 'Taego',
        displayName: mapDisplayNames.taego,
        size: "8x8",
        layout: taegoMapPic,
        thumbnail: taegoThumb,
        grid: svgGrid["8x8"],
        defaultZoom: zoomMap["8x8"],
    },
    sanhok: {
        mapName: 'Sanhok',
        displayName: mapDisplayNames.sanhok,
        size: "4x4",
        layout: sanhokMapPic,
        thumbnail: sanhokThumb,
        grid: svgGrid["4x4"],
        defaultZoom: zoomMap["4x4"],
    },
    vikendi: {
        mapName: 'Vikendi',
        displayName: mapDisplayNames.vikendi,
        size: "8x8",
        layout: vikendiMapPic,
        thumbnail: vikendiThumb,
        grid: svgGrid["8x8"],
        defaultZoom: zoomMap["8x8"],
    },
    deston: {
        mapName: 'Deston',
        displayName: mapDisplayNames.deston,
        size: "8x8",
        layout: destonMapPic,
        thumbnail: destonThumb,
        grid: svgGrid["8x8"],
        defaultZoom: zoomMap["8x8"],
    },
    rondo: {
        mapName: 'Rondo',
        displayName: mapDisplayNames.rondo,
        size: "8x8",
        layout: rondoMapPic,
        thumbnail: rondoThumb,
        grid: svgGrid["8x8"],
        defaultZoom: zoomMap["8x8"],
    }
}


export const getMapParams = (map: string) => {
    if (Object.keys(mapsParams).includes(map)){
        return mapsParams[map as mapNamesUnion];
    }
}

export const getMapDisplayName = (map: string) => {
    return (mapDisplayNames as {[key: string]: string})[map] || map;
}

export const getThumbnails = () => {
    return (Object.entries(mapsParams) as Array<[mapNamesUnion, MapsParam]>).map(([key, el]) => ({
        key,
        name: el.displayName,
        englishName: el.mapName.toUpperCase(),
        thumb: el.thumbnail
      }))
}
