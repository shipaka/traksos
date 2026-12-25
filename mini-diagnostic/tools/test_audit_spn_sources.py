import unittest
from audit_spn_sources import review, CANBOAT_URL


def c(spn,label,unit='',source=CANBOAT_URL,scope='PGN 64947',kind='CANboat'):
    return {'spn':spn,'label':label,'unit':unit,'source':source,'scope':scope,'kind':kind}


class SpnAuditTest(unittest.TestCase):
    def test_existing_temperature_pressure_conflict_quarantined(self):
        known={3246:{'label':'Температура на выходе DPF','unit':'','dimension':'temperature','source':'https://example.test/volvo.pdf','scope':'VECU4 p40'}}
        r=review(known,[c(3246,'Aftertreatment 1 Outlet Gas Pressure 2','Pa')]);q=r['queue'][0]
        self.assertEqual('HOLD_DIMENSION_CONFLICT',q['status']);self.assertEqual(['pressure'],q['candidateDimensions'])
        self.assertEqual(['temperature'],q['baseline']['dimensions']);self.assertFalse(q['publicationReady'])
        self.assertEqual('Температура на выходе DPF',known[3246]['label'])

    def test_unit_dimension_normalization_and_internal_conflict(self):
        known={10:{'label':'Давление','unit':'кПа'}}
        r=review(known,[c(10,'Pressure','Pa'),c(11,'Temperature','Pa')]);status={q['spn']:q['status'] for q in r['queue']}
        self.assertEqual({10:'EXISTING_NO_REPLACE',11:'HOLD_DIMENSION_CONFLICT'},status)

    def test_ambiguity_across_sources_and_dedup_never_authorize(self):
        a=c(123,'Knob','',scope='source A');b=c(123,'Switch','',scope='source B')
        r=review({},[a,a,b,c(555,'Temperature','K')]);self.assertEqual(1,r['summary']['duplicateObservations'])
        self.assertEqual(['HOLD_AMBIGUITY','REVIEW_NEW'],[q['status'] for q in r['queue']])
        self.assertTrue(all(not q['publicationReady'] for q in r['queue']))

    def test_bad_ids_and_source_scope_held_and_oem_pair_not_promoted(self):
        a=c(77,'Temperature','K',kind='OEM');a['source_only_fmi_count']=8
        r=review({},[a,c(0,'zero'),c(524287,'unavailable'),c('77','string'),c(1,'x',source='http://bad'),c(2,'missing',scope=''),c(516096,'private')])
        self.assertEqual(8,r['summary']['oemFmiAssociationsSourceOnly']);self.assertEqual(0,r['summary']['readyForPublication'])
        self.assertEqual(3,r['summary']['statuses']['HOLD_INVALID']);self.assertEqual(2,r['summary']['statuses']['HOLD_PROVENANCE'])
        self.assertEqual(1,r['summary']['statuses']['HOLD_OEM_OR_REVISION_RANGE'])

    def test_malformed_url_and_preexisting_ambiguity_are_fail_closed(self):
        known={10:{'label':'Temperature and pressure','unit':''}}
        r=review(known,[c(10,'Signal'),c(11,'Temperature','K',source='https://[broken')])
        self.assertEqual('HOLD_DIMENSION_CONFLICT',r['queue'][0]['status'])
        self.assertEqual('HOLD_PROVENANCE',r['queue'][1]['status'])
        self.assertEqual(0,r['summary']['readyForPublication'])


if __name__=='__main__':unittest.main()
