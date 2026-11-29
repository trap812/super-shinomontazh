export const BRANCH_IDS = ["leninsky", "veteranov", "avtovo"] as const;
export type BranchId = typeof BRANCH_IDS[number];
export type Branch = {id:BranchId;name:string;metro:string;address:string;directionsNote?:string;mapUrl:string;mapEmbedUrl:string;routeUrl:string;phones:string[];photos:{src:string;alt:string;credit:string}[]};
export const TYRE_PHONES = ["+7 (909) 578-40-14", "+7 (921) 363-20-25"];
function route(address:string){return "https://yandex.ru/maps/?rtext=~"+encodeURIComponent("Санкт-Петербург, "+address)+"&rtt=auto";}
export const BRANCHES:Branch[] = [
  {id:"leninsky",name:"Ленинский, 141",metro:"Ленинский проспект",address:"Ленинский проспект, 141",mapUrl:"https://yandex.ru/maps/org/super_shinomontazh_24/126459440271/",mapEmbedUrl:"https://yandex.ru/map-widget/v1/?oid=126459440271&ol=biz&z=16",routeUrl:route("Ленинский проспект, 141"),phones:TYRE_PHONES,photos:[{src:"/photos/super-shinomontazh-exterior.webp",alt:"Въезд в шиномонтаж на Ленинском проспекте, 141",credit:"Медиа-Старт · Яндекс Карты"},{src:"/photos/workshop.jpg",alt:"Оборудование шиномонтажа на Ленинском проспекте, 141",credit:"Медиа-Старт · Яндекс Карты"}]},
  {id:"veteranov",name:"Народного Ополчения, 30",metro:"Проспект Ветеранов",address:"проспект Народного Ополчения, 30",mapUrl:"https://yandex.ru/maps/?oid=117352820658&ol=biz",mapEmbedUrl:"https://yandex.ru/map-widget/v1/?oid=117352820658&ol=biz&z=16",routeUrl:route("проспект Народного Ополчения, 30"),phones:TYRE_PHONES,photos:[{src:"/photos/veteranov-exterior-2.webp",alt:"Территория шиномонтажа на проспекте Народного Ополчения, 30",credit:"Яндекс Карты · июль 2023"}]},
  {id:"avtovo",name:"Краснопутиловская, 63",metro:"Автово",address:"Краснопутиловская улица, 63",directionsNote:"Въезд: участок 101, севернее дома 63, корпус 2, литера А.",mapUrl:"https://yandex.ru/maps/?oid=44179121862&ol=biz",mapEmbedUrl:"https://yandex.ru/map-widget/v1/?oid=44179121862&ol=biz&z=16",routeUrl:route("Краснопутиловская улица, участок 101 (севернее дома 63, корпус 2, литера А)"),phones:TYRE_PHONES,photos:[{src:"/photos/avtovo-exterior.webp",alt:"Въезд в шиномонтаж на Краснопутиловской улице",credit:"Медиа-Старт ООО · Яндекс Карты"},{src:"/photos/avtovo-workshop.webp",alt:"Оборудование шиномонтажа на Краснопутиловской улице",credit:"Медиа-Старт ООО · Яндекс Карты"}]},
];
export function branchById(value:string|null|undefined):Branch{return BRANCHES.find(branch=>branch.id===value)??BRANCHES[0];}
export function isBranchId(value:unknown):value is BranchId{return typeof value==="string"&&(BRANCH_IDS as readonly string[]).includes(value);}
export const AUTO_SERVICE={address:"улица Солдата Корзуна, 10",phone:"+7 (952) 362-07-63",note:"Автосервис, въезд в гаражи",routeUrl:route("улица Солдата Корзуна, 10")};

