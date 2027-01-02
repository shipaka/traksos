package ru.traksos.app

// Из корня репозитория:
// kotlinc android/app/src/main/java/ru/traksos/app/IncomingCall.kt android/checks/IncomingCallCheck.kt -include-runtime -d /tmp/calls.jar
// java -jar /tmp/calls.jar
fun main() {
    val order = "a16069a7-6bf7-4609-ac0f-dd1b77a19c28"
    val stamp = "2027-01-02T15:00:00.123Z"
    val deadline = 1_798_902_000_123L
    val now = deadline - 15_000
    val values = mapOf("orderId" to order, "ringUntil" to stamp)
    val priority = checkNotNull(IncomingCall.fromPush(values))
    check(!priority.auction && priority.orderId == order && priority.ringUntil == deadline)
    check(priority.shouldNotify(null, deadline - 1_001))
    check(!priority.shouldNotify(null, deadline - 1_000))
    check(!priority.shouldNotify(null, deadline + 1))
    check(priority.isCurrent(priority.stamp, deadline - 1))
    check(!priority.isCurrent(priority.stamp, deadline))
    check(!priority.isCurrent(null, now))
    check(!priority.isCurrent(priority.answeredStamp, now))
    check(!priority.shouldNotify(priority.stamp, now))
    check(!priority.shouldNotify(priority.answeredStamp, now))
    check(IncomingCall.deadline(priority.answeredStamp) == deadline)
    println("PASS priority deadline, duplicate delivery and double answer")

    val auction = checkNotNull(IncomingCall.fromPush(values + mapOf(
        "auction" to "true", "price" to "150000", "ringUntil" to "2027-01-02T15:00:45.123Z",
    )))
    check(auction.auction && auction.ringUntil == deadline + 45_000)
    check(auction.tag == priority.tag && auction.shouldNotify(priority.stamp, now))
    check(!priority.shouldNotify(auction.stamp, now))
    check(!priority.isCurrent(auction.stamp, now))
    check(!auction.isCurrent(priority.stamp, now))
    check(auction.isCurrent(auction.stamp, now))
    val restored = checkNotNull(IncomingCall.fromFields(order.uppercase(), auction.ringUntil, true))
    check(restored.tag == auction.tag && restored.isCurrent(auction.stamp, now))
    val wrongKind = checkNotNull(IncomingCall.fromFields(order, auction.ringUntil, false))
    check(!wrongKind.isCurrent(auction.stamp, now))
    val other = checkNotNull(IncomingCall.fromFields(order.dropLast(1) + "9", auction.ringUntil, true))
    check(other.tag != auction.tag)
    println("PASS newer auction, stale priority tap, independent order and restored fields")

    check(IncomingCall.fromPush(values - "ringUntil") == null)
    check(IncomingCall.fromPush(values - "orderId") == null)
    check(IncomingCall.fromPush(values + ("auction" to "yes")) == null)
    check(IncomingCall.fromFields(order, 0, true) == null)
    for (bad in listOf("", order + "/accept", " $order", order.drop(1), "x" + order.drop(1))) {
        check(IncomingCall.fromPush(values + ("orderId" to bad)) == null)
    }
    for (bad in listOf("", stamp + " ", "2027-02-29T15:00:00.123Z", "2027-01-02T24:00:00.123Z",
        "2027-01-02T15:00:00.123+03:00", "2027-01-02T15:00:00.1Z", "not a deadline")) {
        check(IncomingCall.fromPush(values + ("ringUntil" to bad)) == null)
    }
    check(IncomingCall.fromPush(values + ("ringUntil" to "2028-02-29T23:59:59.999Z"))?.ringUntil == 1_835_481_599_999L)
    println("PASS strict UTC and malformed call rejection")
}
