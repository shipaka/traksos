# ISO-TP selected address coverage

Each selected response CAN ID now has separate observed-frame, full DTC-list and partial/other-result counters. A missing selected address makes a mixed review partial even when another address returned a list. A capture without any selected frame remains unrecognized. Standard and extended identifiers stay distinct. Count-only and negative responses do not count as lists. No change to transmission, physical ECU identity, Flow Control validation or confirmed compatibility. Three regression tests added; CI pending.
