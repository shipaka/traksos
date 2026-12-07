package ru.traksos.minidiagnostic

// Separate research inventory: specifications and circuit references are not DTCs.
internal object MiniManualFactsSnapshot {
    data class Row(val group:String,val title:String,val maker:String,val model:String?,val system:String,
        val kind:String,val label:String,val value:String,val scope:String,val source:String)

    fun rows():List<Row> {
        val wp=ShacmanWp12Manual
        val base=(wp.specs.map{fact->
            Row("wp12-e40","Weichai WP12 E40","Shacman",null,TruckSystem.ENGINE.name,"specification",
                fact.label,fact.value,wp.SCOPE,wp.pageUrl(fact.page))
        }+wp.circuits.map{fact->
            Row("wp12-e40","Weichai WP12 E40","Shacman",null,TruckSystem.ENGINE.name,"circuit",
                fact.label,fact.value,wp.SCOPE,wp.pageUrl(fact.page))
        }+wp.variants.flatMap{variant->
            val id=variant.model.lowercase(java.util.Locale.ROOT).replace('.','-')
            val scope=wp.SCOPE+" Точная маркировка: "+variant.model
            listOf(
                Row(id,variant.model,"Shacman",null,TruckSystem.ENGINE.name,"specification",
                    "Мощность",variant.powerKw.toString()+" кВт",scope,wp.pageUrl(12)),
                Row(id,variant.model,"Shacman",null,TruckSystem.ENGINE.name,"specification",
                    "Крутящий момент",variant.torqueNm.toString()+" Н·м",scope,wp.pageUrl(12))
            )
        }+ShacmanServiceManualFacts.groups.flatMap{group->
            group.facts.map{fact->
                val kind=when {
                    fact.label.contains("противоречие",ignoreCase=true)->"conflict"
                    fact.label=="Сопоставляемый раздел ТО"||fact.label=="Электросхема EDC17"->"reference"
                    else->"specification"
                }
                Row(group.id,group.title,"Shacman",group.model,group.system.name,kind,
                    fact.label,fact.value,group.scope,fact.source)
            }
        }+ShacmanModelProfiles.entries.flatMap{profile->
            profile.facts.map{fact->
                // Group metadata must have one system and identical scope.
                val id="oem-"+profile.model.lowercase(java.util.Locale.ROOT)+"-"+fact.system.name.lowercase(java.util.Locale.ROOT).replace('_','-')
                Row(id,profile.model+" — каталожные сведения","Shacman",profile.model,fact.system.name,"reference",
                    fact.label,fact.value,ShacmanModelProfiles.SCOPE,profile.source)
            }
        }+ShacmanCumminsMReference.entries.flatMap{engine->
            val group="cummins-"+engine.id.lowercase(java.util.Locale.ROOT)
            val title="Cummins "+engine.id
            val specs=engine.facts.map{(label,value)->
                Row(group,title,"Shacman",null,TruckSystem.ENGINE.name,"reference",
                    label,value,ShacmanCumminsMReference.SCOPE,ShacmanCumminsMReference.SOURCE)
            }
            specs+engine.models.sorted().map{model->
                Row(group+"-"+model.lowercase(java.util.Locale.ROOT),title+" — "+model,"Shacman",model,
                    TruckSystem.ENGINE.name,"reference","Вариант двигателя",title,
                    ShacmanCumminsMReference.SCOPE,ShacmanCumminsMReference.SOURCE)
            }
        }).sortedWith(compareBy({it.group},{it.label}))
        require(base.distinctBy{it.group to it.label}.size==base.size)
        return base
    }
    fun encode(rows:List<Row> = rows()):ByteArray {
        require(rows.size in 1..10000)
        val sorted=rows.sortedWith(compareBy({it.group},{it.label}))
        require(sorted.distinctBy{it.group to it.label}.size==sorted.size)
        fun q(v:String)=TechBaseSnapshotJson.quote(v)
        val result=buildString{
            append("{\"schema\":1,\"publication\":\"research_only\",\"recordType\":\"manual_facts\",\"rowCount\":")
            append(sorted.size).append(",\"rows\":[")
            sorted.forEachIndexed{i,r->
                if(i>0)append(',')
                append("{\"group\":").append(q(r.group))
                append(",\"title\":").append(q(r.title))
                append(",\"maker\":").append(q(r.maker))
                append(",\"model\":").append(r.model?.let(::q)?:"null")
                append(",\"system\":").append(q(r.system))
                append(",\"kind\":").append(q(r.kind))
                append(",\"label\":").append(q(r.label))
                append(",\"value\":").append(q(r.value))
                append(",\"scope\":").append(q(r.scope))
                append(",\"source\":").append(q(r.source)).append('}')
            }
            append("]}\n")
        }.toByteArray(Charsets.UTF_8)
        require(result.size<=4*1024*1024)
        return result
    }
}
