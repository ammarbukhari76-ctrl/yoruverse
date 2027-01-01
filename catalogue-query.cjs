'use strict';
// Exact existing public metadata query shapes, not arbitrary GraphQL.
const MEDIA_FIELDS = `id type isAdult title{romaji english native} coverImage{extraLarge large color} bannerImage format episodes status averageScore popularity season seasonYear genres description(asHtml:false) trailer{id site} siteUrl`;
const LIST_QUERY = `query($page:Int,$perPage:Int,$sort:[MediaSort],$season:MediaSeason,$seasonYear:Int,$search:String,$format:MediaFormat,$genre_in:[String],$averageScore_greater:Int,$status:MediaStatus){Page(page:$page,perPage:$perPage){pageInfo{hasNextPage total} media(type:ANIME,sort:$sort,season:$season,seasonYear:$seasonYear,search:$search,format:$format,genre_in:$genre_in,averageScore_greater:$averageScore_greater,status:$status,isAdult:false){${MEDIA_FIELDS}}}}`;
// Separate query keeps all existing metadata caches and other catalogue screens unchanged.
const FEATURED_QUERY = LIST_QUERY.replace('$status:MediaStatus)', '$status:MediaStatus,$startDate_greater:FuzzyDateInt,$startDate_lesser:FuzzyDateInt)').replace('status:$status,isAdult:false','status:$status,startDate_greater:$startDate_greater,startDate_lesser:$startDate_lesser,isAdult:false').replace(MEDIA_FIELDS,MEDIA_FIELDS+' startDate{year month day}');
const DETAIL_QUERY = `query($id:Int){Media(id:$id,type:ANIME,isAdult:false){${MEDIA_FIELDS} relations{edges{relationType(version:2) node{${MEDIA_FIELDS}}}}}}`;
const RECS_QUERY = `query($id:Int){Media(id:$id,type:ANIME,isAdult:false){recommendations(sort:RATING_DESC,perPage:10){nodes{mediaRecommendation{${MEDIA_FIELDS}}}}}}`;
module.exports={LIST_QUERY,FEATURED_QUERY,DETAIL_QUERY,RECS_QUERY};
