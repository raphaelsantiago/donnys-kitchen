export function FestiveSop() {
  return <article className="card stack" aria-labelledby="festive-sop">
    <h2 id="festive-sop">Festive pre-order SOP</h2>
    <ol className="stack">
      <li><strong>Verify the written menu.</strong> Confirm the package name, component names and quantities, servings, dietary and allergen details, tax classification, and final INR selling price. Leave unverified packages in draft. Omit wine and wine add-ons.</li>
      <li><strong>Set up the campaign.</strong> In Owner View, open <strong>Campaigns</strong> and save an enabled campaign with its start and end times in India time.</li>
      <li><strong>Create fulfilment slots.</strong> In <strong>Festive packages</strong>, set the date and time, pickup or delivery, and the maximum number of packages the kitchen can fulfil per slot. Several packages can share one slot and its capacity.</li>
      <li><strong>Set the booking window.</strong> Link the package to the campaign and assign its slots. Set the opening time, cutoff and lead time in minutes. The earliest applicable limit closes booking.</li>
      <li><strong>Publish after sign-off.</strong> Check the verified-menu box and publish. Review the package under <strong>Customer View → Festive</strong> during the campaign and verify that its dates and price match the written menu.</li>
      <li><strong>Manage reservations.</strong> In <strong>Orders</strong>, confirm the fulfilment date and reference. For manual UPI, verify the amount received before confirming payment. Cancel an abandoned unpaid reservation to return its units to the slot.</li>
      <li><strong>Coordinate handoff.</strong> Agree any delivery fee before payment. Book Porter separately and paste its tracking link into the paid order. Change dates by creating a new slot; leave the schedule on already-booked orders intact.</li>
    </ol>
    <a href="/kitchen?guide=1">Kitchen View SOP</a>
  </article>
}

export function KitchenSop() {
  return <article className="card stack" aria-labelledby="kitchen-sop">
    <h2 id="kitchen-sop">Kitchen View SOP</h2>
    <ol className="stack">
      <li><strong>Start the shift.</strong> Sign in with your staff account, open Kitchen View, and refresh the queue. Use the <strong>Scheduled orders</strong> list to check the upcoming times in IST.</li>
      <li><strong>Plan each order.</strong> Match its reference, fulfilment time, pickup or delivery method, and package quantity. Check the recorded components, servings and allergens before starting.</li>
      <li><strong>Start preparation.</strong> Select <strong>Start preparation</strong> when work begins. Escalate missing components, allergen questions or scheduling changes to the owner.</li>
      <li><strong>Pack and verify.</strong> Match the labels and package count to the ticket. Mark <strong>Ready</strong> only after the order is complete and ready for handoff.</li>
      <li><strong>Complete handoff.</strong> For pickup, mark <strong>Collected</strong> after handoff. For delivery, confirm that the owner has attached the Porter link, then mark <strong>Dispatched</strong> after giving the order to the driver.</li>
    </ol>
    <a href="/kitchen">Back to Kitchen View</a>
  </article>
}
