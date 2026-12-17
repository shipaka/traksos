package ru.traksos.minidiagnostic

import org.json.JSONObject

internal data class MiniFolderOption(val id:String,val label:String,val children:List<MiniFolderOption> = emptyList())
internal data class MiniFolderBrand(val node:MiniFolderOption,val kind:String)
internal data class MiniFolderMaterial(val path:List<String>,val id:String,val version:String,val title:String,val from:Int?,val to:Int?) {
    fun matchesYear(year:Int?)=year==null||(from!=null&&to!=null&&year in from..to)
}
internal data class MiniFolderCatalog(val brands:List<MiniFolderBrand>,val systems:List<MiniFolderOption>,
    val channels:List<MiniFolderOption>,val materials:List<MiniFolderMaterial>,val blockLabels:Map<List<String>,String>) {
    fun options(path:List<String>):List<MiniFolderOption> {
        fun List<MiniFolderOption>.option(id:String?)=firstOrNull{it.id==id}
        val system=systems.option(path.getOrNull(3))
        return when(path.size){
            0->listOf(MiniFolderOption("truck","Грузовики"),MiniFolderOption("trailer","Прицепы"))
            1->brands.filter{it.kind==path.last()}.map{it.node}
            2->brands.firstOrNull{it.kind==path[0]&&it.node.id==path[1]}?.node?.children.orEmpty()
            3->systems
            4->system?.children.orEmpty().map{it.copy(label=blockLabels[path.drop(1)+it.id]?:it.label)}
            5->system?.children.orEmpty().option(path.last())?.children.orEmpty()
            6->channels
            else->emptyList()
        }.sortedBy{it.label.lowercase()}
    }
    // Count only descendants of the selected catalog path, not similar labels.
    fun descendantCount(path:List<String>,year:Int?):Int {
        if(path.isEmpty())return materials.count{it.matchesYear(year)}
        val brand=brands.firstOrNull{it.kind==path[0]&&it.node.id==path.getOrNull(1)}
        if(path.size>=2&&brand==null)return 0
        val prefix=path.drop(1)
        val allowedBrands=brands.filter{it.kind==path[0]}.map{it.node.id}.toSet()
        return materials.count{it.path.firstOrNull() in allowedBrands &&
            it.path.take(prefix.size)==prefix && it.matchesYear(year)}
    }
    // Same registered subsection only. This is navigation, not a component relationship.
    fun sectionMaterials(current:MiniFolderMaterial,year:Int?):List<MiniFolderMaterial>{
        if(current.path.size!=6 || current !in materials)return emptyList()
        return materials.filter{it.path.size==6 && it.path.take(5)==current.path.take(5) &&
            (it.id!=current.id||it.version!=current.version) && it.matchesYear(year)}
            .distinctBy{it.id to it.version}
            .sortedWith(compareBy<MiniFolderMaterial>{it.path.last()}.thenBy{it.title.lowercase()}.thenBy{it.id})
    }
    // Explicit relations from approved Actros MP4 / 715 material, not title matching.
    fun confirmedComponentLinks(current:MiniFolderMaterial,year:Int?):List<MiniFolderMaterial>{
        val prefix=listOf("mercedes","actros-mp4","transmission","tcm")
        if(current !in materials || current.version!="r1" || current.path.take(4)!=prefix || !current.matchesYear(year))
            return emptyList()
        val a5=MiniSharedPowerShiftNode.A5.materialId
        val y900=MiniSharedPowerShiftNode.Y900.materialId
        val b505=MiniSharedPowerShiftNode.B505.materialId
        val targetIds=when(current.id){
            a5->listOf(y900,b505)
            y900,b505->listOf(a5)
            else->emptyList()
        }
        return targetIds.mapNotNull{id->
            materials.filter{it.id==id && it.version=="r1" && it.path.take(4)==prefix && it.matchesYear(year)}
                .distinct().singleOrNull()
        }
    }
    fun entries(path:List<String>,year:Int?)=materials.filter{it.path==path.drop(1)&&it.matchesYear(year)}
        .sortedBy{it.title.lowercase()}
}
private val folderId=Regex("[a-z0-9][a-z0-9-]{0,95}")
private fun JSONObject.id(key:String)=getString(key).also{require(folderId.matches(it))}
private fun JSONObject.label(key:String,limit:Int=140)=getString(key).also{
    require(it.isNotBlank()&&it.length<=limit&&it.none{ch->ch.isISOControl()})
}
private fun JSONObject.objects(key:String,max:Int):List<JSONObject>{
    val values=getJSONArray(key)
    require(values.length()<=max)
    return (0 until values.length()).map(values::getJSONObject)
}
private fun JSONObject.option(children:List<MiniFolderOption> = emptyList())=MiniFolderOption(id("id"),label("label"),children)
private fun JSONObject.year(key:String)=if(isNull(key))null else getInt(key).also{require(it in 1900..2100)}

internal fun readMiniFolderCatalog(raw:JSONObject):MiniFolderCatalog {
    require(raw.getString("revision")=="r1")
    val brands=raw.objects("brands",50).map{b->
        val kind=b.getString("kind").also{require(it=="truck"||it=="trailer")}
        MiniFolderBrand(b.option(b.objects("series",100).map{it.option()}),kind)
    }
    val systems=raw.objects("systems",30).map{s->s.option(s.objects("blocks",30).map{b->
        b.option(b.objects("subtypes",20).map{it.option()})
    })}
    val channels=raw.objects("channels",12).map{it.option()}
    val blockLabels=raw.objects("knownBlockLabels",200).associate{p->
        listOf("brand","series","system","block").map(p::id) to p.label("label")
    }
    val keys=listOf("brand","series","system","block","subtype","channel")
    val material=raw.objects("placements",15000).mapNotNull{p->
        val ref=p.getJSONObject("ref")
        val version=ref.getString("version")
        val from=p.year("yearFrom");val to=p.year("yearTo")
        require(from==null||to==null||from<=to)
        if(version!="r1")return@mapNotNull null
        MiniFolderMaterial(keys.map(p::id),ref.id("id"),version,p.label("title",350),from,to)
    }
    return MiniFolderCatalog(brands,systems,channels,material,blockLabels)
}
