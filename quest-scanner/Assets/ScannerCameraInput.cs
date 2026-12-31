namespace Venom.QuestScanner
{
    // Camera inputs are consumed even while waiting for permission or transport.
    public static class ScannerCameraInput
    {
        public enum Action { Room, Open, Confirm, Select, Stop, Stay }

        public static Action Resolve(bool inCameraView, bool armed, bool cameras,
            bool confirm, bool stop, bool alternate)
        {
            if (!inCameraView) return cameras ? Action.Open : Action.Room;
            if (stop) return Action.Stop;
            if (armed) return Action.Stay;
            if (cameras || alternate) return Action.Select;
            if (confirm) return Action.Confirm;
            return Action.Stay;
        }
    }
}
