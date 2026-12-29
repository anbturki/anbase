"use client";
import {
  Button,
  Checkbox,
  Label,
  Progress,
  Slider,
  Switch,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@anbase/components";
import {
  InputOTP,
  InputOTPGroup,
  InputOTPSlot,
} from "@anbase/components/input-otp";
import { useState } from "react";
export function OtpDemo() {
  const [v, setV] = useState("284");
  return (
    <InputOTP maxLength={6} value={v} onChange={setV} aria-label="Code">
      <InputOTPGroup>
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <InputOTPSlot key={i} index={i} />
        ))}
      </InputOTPGroup>
    </InputOTP>
  );
}
export function ButtonsDemo() {
  return (
    <div className="flex flex-wrap items-center justify-center gap-2">
      <Button size="sm">Save</Button>
      <Button size="sm" variant="outline">
        Preview
      </Button>
      <Button size="sm" variant="secondary">
        Copy
      </Button>
      <Button size="sm" variant="destructive">
        Delete
      </Button>
    </div>
  );
}
export function ControlsDemo() {
  const [n, setN] = useState([60]);
  return (
    <div className="flex w-full max-w-64 flex-col gap-3.5">
      <div className="flex items-center justify-between">
        <Label htmlFor="d-sw">Email me</Label>
        <Switch id="d-sw" defaultChecked size="sm" />
      </div>
      <div className="flex items-center gap-2">
        <Checkbox id="d-ck" defaultChecked />
        <Label htmlFor="d-ck">Weekly summary</Label>
      </div>
      <Slider value={n} onValueChange={setN} thumbLabels="Volume" />
      <Progress value={n[0]} aria-label="Progress" />
    </div>
  );
}
export function TabsDemo() {
  return (
    <Tabs defaultValue="a" className="w-full max-w-64">
      <TabsList>
        <TabsTrigger value="a">Members</TabsTrigger>
        <TabsTrigger value="b">Roles</TabsTrigger>
        <TabsTrigger value="c">Keys</TabsTrigger>
      </TabsList>
      <TabsContent value="a" className="text-sm text-muted-foreground">
        4 people
      </TabsContent>
      <TabsContent value="b" className="text-sm text-muted-foreground">
        Owner, editor, viewer
      </TabsContent>
      <TabsContent value="c" className="text-sm text-muted-foreground">
        2 active keys
      </TabsContent>
    </Tabs>
  );
}
